package com.kidzone.data.repository

import android.content.Context
import android.net.Uri
import androidx.glance.appwidget.updateAll
import com.kidzone.R
import com.kidzone.analytics.AnalyticsHelper
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.AuthResult
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.userProfileChangeRequest
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.kidzone.data.local.KidZoneDatabase
import com.kidzone.data.local.LoginAttemptLimiter
import com.kidzone.data.local.UserEntity
import com.kidzone.data.remote.AuthEmailSender
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.data.remote.dto.UserDto
import com.kidzone.data.remote.dto.UserPrivateDto
import com.kidzone.di.ApplicationScope
import com.kidzone.domain.model.User
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.SignInProvider
import com.kidzone.domain.service.ImageCompressorPort
import com.kidzone.logging.logFailure
import com.kidzone.utils.AppConfig
import com.kidzone.utils.AuthException
import com.kidzone.utils.DateUtils
import com.kidzone.utils.OpResult
import com.kidzone.widget.NearbyPlacesWidget
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import timber.log.Timber
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/** Ile najdłużej wylogowanie czeka na odpięcie tokenu powiadomień. */
private const val TOKEN_REMOVAL_TIMEOUT_MS = 3_000L

private const val METHOD_PASSWORD = "password"
private const val METHOD_GOOGLE = "google"

/**
 * 🎯 Odpowiedzialności:
 * - Implementacja [AuthRepository] oparta o Firebase Authentication + Firestore.
 * - Zarządzanie cyklem życia sesji użytkownika oraz synchronizacja profilu (publiczny i prywatny).
 * - Zarządzanie lokalnym cache'em danych użytkowników w Room (UserDao).
 * - Obsługa blokad konta (bans) i reautentykacji Google/Email.
 *
 * 🚫 Poza zakresem:
 * - Brak bezpośredniego zarządzania UI (delegowane do ViewModeli).
 * - Brak walidacji siły hasła (delegowane do PasswordPolicy).
 *
 * 📥 Wejście:
 * - Poświadczenia użytkownika (Email, Google ID Token).
 * - Lokalny identyfikator użytkownika z bazy lokalnej.
 *
 * 📤 Wyjście:
 * - Reaktywny strumień aktualnego użytkownika ([currentUser]).
 * - Wyniki operacji [OpResult] z typowanymi wyjątkami [AuthException].
 *
 * ✅ Gwarancje:
 * - Spójność danych między Firebase Auth a Firestore (Self-healing w ensureUserDoc).
 * - Bezpieczne usuwanie danych lokalnych po wylogowaniu.
 *
 * 🔌 Offline:
 * - Wspiera odczyt profilu i rankingów z bazy Room, gdy sieć jest niedostępna.
 * - Synchronizuje zmiany profilu wyłącznie w trybie online.
 *
 * 🧵 Wątki:
 * - Bezpieczne do wywołania z dowolnego wątku (Dispatcher.IO dla Room).
 *
 * 🧪 Testowalność:
 * - Pełne wstrzykiwanie zależności (Firestore, Auth, Storage, Database).
 *
 * 🧼 Lifecycle:
 * - AuthStateListener jest automatycznie czyszczony przy zakończeniu subskrypcji Flow.
 */
@Suppress("LargeClass", "LongParameterList")
@Singleton
class FirebaseAuthRepository @Inject constructor(
    private val firebaseAuth: FirebaseAuth,
    private val firestore: FirebaseFirestore,
    private val firebaseStorage: FirebaseStorage,
    private val database: KidZoneDatabase,
    private val authEmailSender: AuthEmailSender,
    private val loginAttemptLimiter: LoginAttemptLimiter,
    private val imageCompressor: ImageCompressorPort,
    private val dailyLimits: DailyLimits,
    private val analytics: AnalyticsHelper,
    @ApplicationContext private val appContext: Context,
    @ApplicationScope private val externalScope: kotlinx.coroutines.CoroutineScope
) : AuthRepository {

    override val currentUser: Flow<User?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { auth ->
            launch {
                val user = auth.currentUser?.takeIf { it.canUseAppSession() }?.toDomain()
                trySend(user)
                // Przy każdej zmianie w Auth, spróbuj odświeżyć lokalny doc profilu,
                // żeby avatar był dostępny offline.
                if (user != null) {
                    ensureUserDoc(auth.currentUser!!)
                }
            }
        }
        firebaseAuth.addAuthStateListener(listener)
        // Wyemituj aktualna wartosc natychmiast (listener emituje dopiero przy zmianach).
        val initialUser = firebaseAuth.currentUser?.takeIf { it.canUseAppSession() }?.toDomain()
        trySend(initialUser)
        awaitClose { firebaseAuth.removeAuthStateListener(listener) }
    }

    override fun observeUser(userId: String): Flow<User?> = channelFlow {
        if (userId.isBlank()) {
            trySend(null)
            return@channelFlow
        }

        // 1. Obserwuj lokalny cache (Room) jako Single Source of Truth
        val localFlow = database.userDao().observeById(userId)

        // 2. Uruchom synchronizację z Firestore w tle
        val docRef = firestore.collection(FirestoreCollections.USERS).document(userId)
        val shouldObservePrivateProfile = firebaseAuth.currentUser?.uid == userId
        val privateRef = privateProfileRef(userId).takeIf { shouldObservePrivateProfile }

        var publicDto: UserDto? = null
        var privateDto: UserPrivateDto? = null

        fun syncToLocal() {
            var user = publicDto?.toDomain(
                privateProfile = privateDto,
                includeLegacyPrivateFallback = shouldObservePrivateProfile
            ) ?: return

            // Fallback dla adresu e-mail: jeśli obserwujemy własny profil i Firestore
            // nie ma jeszcze adresu (np. po zmianie lub podczas migracji), używamy
            // danych z Firebase Auth jako Single Source of Truth dla tożsamości.
            if (shouldObservePrivateProfile && user.email.isBlank()) {
                val authEmail = firebaseAuth.currentUser?.email
                if (!authEmail.isNullOrBlank()) {
                    user = user.copy(email = authEmail)
                }
            }

            // Aktualizujemy cache lokalny. Dzięki temu Profil, avatar
            // i statystyki będą dostępne natychmiast po starcie offline.
            launch {
                if (user.isBanned) {
                    signOutAndClearLocalSessionState()
                } else {
                    database.userDao().upsert(UserEntity.fromDomain(user))
                }
            }
        }

        val registration = docRef.addSnapshotListener { snapshot, error ->
            if (error != null) {
                // Propagujemy błąd do strumienia, aby UI mogło pokazać "Spróbuj ponownie".
                close(error)
                return@addSnapshotListener
            }
            publicDto = snapshot?.toObject(UserDto::class.java)
            syncToLocal()
        }
        val privateRegistration = privateRef?.addSnapshotListener { snapshot, error ->
            if (error != null) {
                close(error)
                return@addSnapshotListener
            }
            privateDto = snapshot?.toObject(UserPrivateDto::class.java)
            syncToLocal()
        }

        // 3. Emituj dane z Room (uaktualnione przez syncToLocal)
        launch {
            localFlow.collectLatest { entity ->
                send(entity?.toDomain())
            }
        }

        awaitClose {
            registration.remove()
            privateRegistration?.remove()
        }
    }

    override suspend fun signInWithEmail(email: String, password: String): OpResult<User> =
        runFirebase("signInWithEmail") {
            val result = signInCountingFailures(email, password)
            val firebaseUser = result.user
                ?: error("Sign-in succeeded, but Firebase did not return a user")

            // Blokada logowania bez potwierdzonego emaila.
            // Google Sign-In jest zwolniony (email zweryfikowany z natury).
            if (!firebaseUser.canUseAppSession()) {
                // Wyślij ponownie link weryfikacyjny (na wypadek gdyby stary wygasł)
                runCatching { authEmailSender.sendVerification(firebaseUser) }
                    .onFailure { logFailure("sendVerification", it) }
                // Wyloguj – nie pozwól na dostęp do apki
                signOutAndClearLocalSessionState()
                throw AuthException.EmailNotVerified
            }

            ensureUserDoc(firebaseUser)

            // Sprawdź blokadę konta
            checkBanStatus(firebaseUser.uid)

            analytics.logLogin(METHOD_PASSWORD)
            firebaseUser.toDomain()
        }

    override suspend fun registerWithEmail(
        name: String,
        email: String,
        password: String
    ): OpResult<User> = runFirebase("registerWithEmail") {
        val result = firebaseAuth.createUserWithEmailAndPassword(email, password).await()
        val firebaseUser = result.user
            ?: error("Registration succeeded, but Firebase did not return a user")

        // Z perspektywy Firebase Auth user jest już utworzony i zalogowany -
        // dlatego dopiero tutaj możemy odpytać Firestore o unikalność loginu
        // (reguły wymagają isSignedIn). Jeśli login okaże się zajęty, robimy
        // rollback przez `firebaseUser.delete()`, żeby nie zostawiać konta
        // Auth-only wiszącego bez doca w `users`.
        try {
            val nameLowercase = name.toUserNameLowercase()
            if (isUsernameTaken(nameLowercase, excludeUid = firebaseUser.uid)) {
                runCatching { firebaseUser.delete().await() }
                throw AuthException.UsernameAlreadyTaken
            }

            // Ustaw display name na FirebaseUser, zeby byl dostepny od razu w UI.
            firebaseUser.updateProfile(
                userProfileChangeRequest { displayName = name }
            ).await()

            // Zapisz publiczny profil i prywatny subdokument z danymi osobowymi.
            val createdAtMillis = System.currentTimeMillis()
            val userDto = UserDto(
                id = firebaseUser.uid,
                name = name,
                nameLowercase = nameLowercase,
                avatarUrl = firebaseUser.photoUrl?.toString(),
                createdAtMillis = createdAtMillis,
                badgeEarnedAt = emptyMap()
            )
            val privateDto = UserPrivateDto(
                userId = firebaseUser.uid,
                email = email,
                createdAtMillis = createdAtMillis,
                updatedAtMillis = createdAtMillis
            )
            val userRef = firestore.collection(FirestoreCollections.USERS)
                .document(firebaseUser.uid)
            val batch = firestore.batch()
            batch.set(userRef, userDto.toPublicFirestoreMap())
            batch.set(privateProfileRef(firebaseUser.uid), privateDto)
            batch.commit()
                .await()

            // Wyślij email weryfikacyjny – link do potwierdzenia konta.
            // Nie blokujemy rejestracji jeśli się nie uda (best-effort).
            runCatching { authEmailSender.sendVerification(firebaseUser) }
                .onFailure { logFailure("sendVerification", it) }

            analytics.logSignUp(METHOD_PASSWORD)
            userDto.toDomain(privateDto)
        } catch (e: Throwable) {
            // Awaria po createUser - sprzątamy konto Auth, by user mógł
            // spróbować ponownie z innymi danymi bez "duchów" w Auth.
            // `runCatching` żeby błąd cleanupu nie zasłonił oryginalnego.
            if (e !is AuthException.UsernameAlreadyTaken) {
                runCatching { firebaseUser.delete().await() }
            }
            throw e
        }
    }

    override suspend fun signInWithGoogle(idToken: String): OpResult<User> = runFirebase("signInWithGoogle") {
        val credential = GoogleAuthProvider.getCredential(idToken, null)
        val result = firebaseAuth.signInWithCredential(credential).await()
        val firebaseUser = result.user
            ?: error("Google sign-in succeeded, but Firebase did not return a user")

        // Self-heal: niezależnie czy to nowy user (isNewUser==true) czy istniejący,
        // upewnij się, że jest dla niego doc w `users`. Ta gałąź zastępuje wcześniejszą
        // logikę "twórz tylko gdy isNewUser" – była zawodna dla legacy userów, którzy
        // logowali się Google'em zanim tworzyliśmy doc.
        ensureUserDoc(firebaseUser)

        // Sprawdź blokadę konta
        checkBanStatus(firebaseUser.uid)

        if (result.additionalUserInfo?.isNewUser == true) {
            analytics.logSignUp(METHOD_GOOGLE)
        } else {
            analytics.logLogin(METHOD_GOOGLE)
        }
        firebaseUser.toDomain()
    }

    override suspend fun sendPasswordResetEmail(email: String): OpResult<Unit> = runFirebase("sendPasswordResetEmail") {
        authEmailSender.sendPasswordReset(email)
        loginAttemptLimiter.clear(email)
    }

    override suspend fun resendVerificationEmail(
        email: String,
        password: String
    ): OpResult<Unit> = runFirebase("resendVerificationEmail") {
        // Logujemy tymczasowo żeby mieć dostęp do FirebaseUser (wysyłka weryfikacji wymaga zalogowania)
        val result = signInCountingFailures(email, password)
        val user = result.user
            ?: error("Could not sign in to send verification")
        try {
            authEmailSender.sendVerification(user)
        } finally {
            // Wyloguj z powrotem – user nie powinien mieć sesji bez weryfikacji
            signOutAndClearLocalSessionState()
        }
    }

    @Suppress("ThrowsCount")
    private suspend fun signInCountingFailures(email: String, password: String): AuthResult {
        loginAttemptLimiter.check(email)
        val result = try {
            firebaseAuth.signInWithEmailAndPassword(email, password).await()
        } catch (e: FirebaseAuthInvalidCredentialsException) {
            loginAttemptLimiter.recordFailure(email)
            throw e
        } catch (e: FirebaseAuthInvalidUserException) {
            loginAttemptLimiter.recordFailure(email)
            throw e
        } catch (e: FirebaseTooManyRequestsException) {
            Timber.w(e, "Firebase blocked sign-in attempts")
            throw AuthException.TooManyLoginAttempts
        }
        loginAttemptLimiter.clear(email)
        return result
    }

    override suspend fun signOut() {
        val uid = firebaseAuth.currentUser?.uid
        
        // 1. Odpinamy token FCM jeszcze jako zalogowany użytkownik: po wylogowaniu reguły odrzucą zapis,
        // a telefon dalej dostawałby powiadomienia tego konta. Bez sieci nie czekamy w nieskończoność.
        if (uid != null) {
            try {
                withTimeoutOrNull(TOKEN_REMOVAL_TIMEOUT_MS) {
                    val token = com.google.firebase.messaging.FirebaseMessaging.getInstance().token.await()
                    privateMessagingRef(uid)
                        .update("fcmTokens", com.google.firebase.firestore.FieldValue.arrayRemove(token))
                        .await()
                    true
                } ?: Timber.w("Push token removal timed out during sign-out")
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                Timber.w(e, "Push token removal failed during sign-out")
            }
        }

        // 2. Lokalny logout – Firebase Auth wylogowujemy od razu,
        // a ciężkie czyszczenie bazy robimy w tle, żeby nie blokować nawigacji.
        firebaseAuth.signOut()
        externalScope.launch {
            try {
                clearLocalSessionState()
            } catch (e: Exception) {
                Timber.w(e, "Error during local session cleanup")
            }
        }
    }

    override suspend fun refreshUser(): OpResult<Unit> = runFirebase("refreshUser") {
        firebaseAuth.currentUser?.reload()?.await()
        Unit
    }

    override suspend fun getUserById(userId: String): OpResult<User> = try {
        require(userId.isNotBlank()) { "userId cannot be blank" }
        val snapshot = firestore.collection(FirestoreCollections.USERS)
            .document(userId)
            .get()
            .await()
        val dto = snapshot.toObject(UserDto::class.java)
        if (dto != null) {
            val user = dto.toPublicDomain()
            // Zapisz publiczne dane lidera w cache, by ranking dział offline.
            database.userDao().upsert(UserEntity.fromDomain(user))
            OpResult.success(user)
        } else {
            OpResult.failure(NoSuchElementException("No user with id=$userId"))
        }
    } catch (e: Exception) {
        logFailure("getUserById", e)
        val cached = database.userDao().getById(userId)
        if (cached != null) {
            OpResult.success(cached.toDomain())
        } else {
            OpResult.failure(e)
        }
    }

    override suspend fun getTopUsers(limit: Int): OpResult<List<User>> = try {
        require(limit > 0) { "limit must be > 0" }
        // Sortowanie po `placesAddedCount` desc – „kto dodał najwięcej miejsc”.
        // Drugorzędny sort po `reviewsCount` w kliencie poniżej (Firestore
        // wymagałby kompozytowego indeksu).
        val snapshot = firestore.collection(FirestoreCollections.USERS)
            .orderBy("placesAddedCount", com.google.firebase.firestore.Query.Direction.DESCENDING)
            .limit(limit.toLong())
            .get()
            .await()
        val users = snapshot.documents
            .mapNotNull { it.toObject(UserDto::class.java)?.toPublicDomain() }
            .sortedWith(
                compareByDescending<User> { it.placesAddedCount }
                    .thenByDescending { it.reviewsCount }
            )
        
        if (users.isNotEmpty()) {
            database.userDao().upsertAll(users.map { UserEntity.fromDomain(it) })
        }
        
        OpResult.success(users)
    } catch (e: Exception) {
        logFailure("getTopUsers", e)
        val cached = database.userDao().getTopUsers(limit)
        if (cached.isNotEmpty()) {
            OpResult.success(cached.map { it.toDomain() })
        } else {
            OpResult.failure(e)
        }
    }

    override suspend fun updateUserProfile(
        displayName: String,
        firstName: String,
        lastName: String,
        avatarUrl: String?
    ): OpResult<User> = try {
        val firebaseUser = firebaseAuth.currentUser
            ?: error("No signed-in user")

        // Sprawdź unikalność loginu (case-insensitive). Jeśli user zostawił
        // ten sam display name co poprzednio, query znajdzie tylko jego
        // własny dokument - excludeUid go odfiltrowuje.
        //
        // Świadomie throw zamiast `return OpResult.failure(...)`: cała funkcja
        // ma expression body (`= try { ... } catch ...`), w którym `return`
        // jest niedozwolony. AuthException łapie się niżej w `catch (e: AuthException)`
        // i mapuje na OpResult.failure(e) bez tracenia typu błędu.
        val nameLowercase = displayName.toUserNameLowercase()
        if (isUsernameTaken(nameLowercase, excludeUid = firebaseUser.uid)) {
            throw AuthException.UsernameAlreadyTaken
        }

        // 1) Zapis do Firestore – merge, żeby nie nadpisać `placesAddedCount`,
        //    `reviewsCount` ani `createdAtMillis`. Mapa zamiast pełnego DTO,
        //    bo merge na DTO też by działał, ale wprost mapa lepiej dokumentuje, co
        //    faktycznie zmieniamy.
        val publicUpdates = mapOf(
            "name" to displayName,
            "nameLowercase" to nameLowercase,
            "avatarUrl" to avatarUrl
        )
        firestore.collection(FirestoreCollections.USERS)
            .document(firebaseUser.uid)
            .set(publicUpdates, SetOptions.merge())
            .await()

        val privateUpdates = mapOf(
            "userId" to firebaseUser.uid,
            "email" to firebaseUser.email.orEmpty(),
            "firstName" to firstName,
            "lastName" to lastName,
            "updatedAtMillis" to System.currentTimeMillis()
        )
        privateProfileRef(firebaseUser.uid)
            .set(privateUpdates, SetOptions.merge())
            .await()

        // 2) Aktualizacja FirebaseAuth – żeby strumień [currentUser] (oparty
        //    o FirebaseUser) zobaczył nowy nick i avatar od razu, zanim
        //    obserwator Firestore wyemituje pełny dokument.
        //    Uwaga: setPhotoUri(null) NIE czyści photoUrl – Firebase Auth
        //    interpretuje null jako "nie zmieniaj". Żeby usunąć avatar
        //    musielibyśmy użyć `userProfileChangeRequest.setPhotoUri(Uri.EMPTY)`,
        //    co dla naszego MVP nie jest potrzebne (brak guzika "Usuń avatar").
        val request = userProfileChangeRequest {
            this.displayName = displayName
            avatarUrl?.let { this.photoUri = Uri.parse(it) }
        }
        firebaseUser.updateProfile(request).await()

        // 3) Zwracamy "świeżego" usera – ProfileViewModel używa głównie
        //    observeUser, ale ten return type jest przydatny w testach
        //    i ewentualnych one-shot wywołaniach.
        OpResult.success(
            firebaseUser.toDomain().copy(
                name = displayName,
                firstName = firstName,
                lastName = lastName,
                avatarUrl = avatarUrl,
                nameLowercase = nameLowercase
            )
        )
    } catch (e: AuthException) {
        OpResult.failure(e)
    } catch (e: Exception) {
        logFailure("updateUserProfile", e)
        OpResult.failure(e)
    }

    override suspend fun uploadAvatar(localUri: Uri): OpResult<String> = try {
        val firebaseUser = firebaseAuth.currentUser
            ?: error("No signed-in user")

        // Stała ścieżka – nadpisywanie istniejącego avatara zamiast tworzenia
        // nowego pliku przy każdym uploadzie. Plus: nie generujemy "śmieci"
        // w bucketcie ani nie musimy ich kasować po edycji.
        // Minus: stary URL z download tokenem przestaje działać dla
        // userów, którzy mieli go zacache'owanego (Coil to zauważa, bo URL
        // ma świeży `?alt=media&token=...`).
        val path = "avatars/${firebaseUser.uid}/avatar.jpg"
        val storageRef = firebaseStorage.reference.child(path)

        val avatar = withContext(Dispatchers.IO) { imageCompressor.compressAvatarToWebp(localUri) }
            ?: error("Avatar could not be decoded")
        dailyLimits.reserveUpload(DailyLimit.AVATARS, path)
        // Nazwa zostaje „avatar.jpg”, bo tej ścieżki używa też usuwanie konta; o formacie mówi MIME.
        storageRef.putBytes(avatar, StorageMetadata.Builder().setContentType("image/webp").build()).await()
        val downloadUrl = storageRef.downloadUrl.await().toString()
        OpResult.success(downloadUrl)
    } catch (e: Exception) {
        logFailure("uploadAvatar", e)
        OpResult.failure(e)
    }

    // ============================================================
    // === Account management
    // ============================================================

    override suspend fun getCurrentSignInProvider(): SignInProvider {
        val user = firebaseAuth.currentUser ?: return SignInProvider.UNKNOWN
        // FirebaseUser.providerData zawiera firebase (firebaseProviderId="firebase")
        // PLUS faktyczny provider (password, google.com, ...). Sprawdzamy oba
        // możliwe znaczniki – jak user się logował obu sposobami (linkowane konto),
        // priorytetyzujemy email/password, bo wtedy zmiana hasła ma sens.
        val providerIds = user.providerData.map { it.providerId }
        return when {
            EmailAuthProvider.PROVIDER_ID in providerIds -> SignInProvider.EMAIL_PASSWORD
            GoogleAuthProvider.PROVIDER_ID in providerIds -> SignInProvider.GOOGLE
            else -> SignInProvider.UNKNOWN
        }
    }

    override suspend fun changePassword(
        currentPassword: String,
        newPassword: String
    ): OpResult<Unit> = try {
        val user = firebaseAuth.currentUser
            ?: error("No signed-in user")
        val email = user.email
            ?: error("Account has no email - password cannot be changed")

        // Reauth – Firebase wymaga "fresh" credentialu do zmiany hasła.
        // EmailAuthProvider.getCredential(email, password) działa tylko dla
        // kont z password providerem. Dla Google by się sypnęło na samym
        // reauthenticate – zostawiamy ten naturalny błąd zamiast
        // pre-emptywnej walidacji, żeby nie duplikować logiki z
        // [getCurrentSignInProvider] (UI i tak ukrywa akcję).
        val credential = EmailAuthProvider.getCredential(email, currentPassword)
        user.reauthenticate(credential).await()

        user.updatePassword(newPassword).await()
        OpResult.success(Unit)
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        // Niepoprawne aktualne hasło (reauth padł).
        OpResult.failure(AuthException.InvalidCredentials)
    } catch (e: FirebaseAuthWeakPasswordException) {
        OpResult.failure(AuthException.WeakPassword)
    } catch (e: Exception) {
        logFailure("changePassword", e)
        OpResult.failure(e)
    }

    override suspend fun changeEmail(
        currentPassword: String,
        newEmail: String
    ): OpResult<Unit> = try {
        val user = firebaseAuth.currentUser
            ?: error("No signed-in user")
        val email = user.email
            ?: error("Account has no email - email cannot be changed")

        val credential = EmailAuthProvider.getCredential(email, currentPassword)
        user.reauthenticate(credential).await()

        // Link potwierdzający zamiast deprecated updateEmail:
        //  - wysyła link weryfikacyjny na NOWY adres,
        //  - zmiana w Auth zachodzi dopiero po kliknięciu linku przez usera,
        //  - działa nawet z włączoną "Email enumeration protection".
        // UI musi wprost zakomunikować, że jeszcze NIE jest zmienione.
        authEmailSender.sendEmailChange(user, newEmail)
        OpResult.success(Unit)
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        // Może być: zły aktualny password (reauth) albo niepoprawny format newEmail.
        // Firebase nie rozróżnia w typie – sprawdzamy message, jak w runFirebase.
        val msg = e.message.orEmpty().lowercase()
        if (msg.contains("email")) {
            OpResult.failure(AuthException.InvalidEmail)
        } else {
            OpResult.failure(AuthException.InvalidCredentials)
        }
    } catch (e: FirebaseAuthUserCollisionException) {
        OpResult.failure(AuthException.EmailAlreadyInUse)
    } catch (e: Exception) {
        logFailure("changeEmail", e)
        OpResult.failure(e)
    }

    override suspend fun deleteAccount(currentPassword: String): OpResult<Unit> = try {
        val user = firebaseAuth.currentUser
            ?: error("No signed-in user")

        val email = user.email
        val isPasswordUser = user.providerData.any { it.providerId == EmailAuthProvider.PROVIDER_ID }
        if (email == null || !isPasswordUser) {
            throw AuthException.AccountDeletionUnsupported
        }

        val credential = EmailAuthProvider.getCredential(email, currentPassword)
        user.reauthenticate(credential).await()

        performAccountDeletion(user)

        OpResult.success(Unit)
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        // Niepoprawne hasło (reauth padł).
        OpResult.failure(AuthException.InvalidCredentials)
    } catch (e: Exception) {
        logFailure("deleteAccount", e)
        OpResult.failure(e)
    }

    override suspend fun deleteAccountWithGoogle(idToken: String): OpResult<Unit> = try {
        val user = firebaseAuth.currentUser
            ?: error("No signed-in user")

        // Reauth przez Google credential
        val credential = GoogleAuthProvider.getCredential(idToken, null)
        user.reauthenticate(credential).await()

        performAccountDeletion(user)

        OpResult.success(Unit)
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        OpResult.failure(AuthException.InvalidCredentials)
    } catch (e: Exception) {
        logFailure("deleteAccountWithGoogle", e)
        OpResult.failure(e)
    }

    /**
     * Wspólna logika usuwania konta po pomyślnym re-auth.
     *
     * Kolejność operacji:
     *  1. Anonimizacja opinii (authorName → "Nieaktywny użytkownik", userId → "")
     *  2. Anonimizacja miejsc (ownerUserId → "")
     *  3. Usunięcie dokumentu users/{uid}
     *  4. Usunięcie avatara z Storage (best-effort)
     *  5. Usunięcie konta Auth (ostatnie — po tym user traci tożsamość)
     */
    private suspend fun performAccountDeletion(user: FirebaseUser) {
        val uid = user.uid
        val anonymousName = "Inactive user"

        // 1) Anonimizacja opinii
        val reviewsSnap = firestore.collection(FirestoreCollections.REVIEWS)
            .whereEqualTo("userId", uid)
            .get()
            .await()
        reviewsSnap.documents.forEach { doc ->
            doc.reference.update(
                mapOf("authorName" to anonymousName, "userId" to "")
            ).await()
        }

        // 2) Anonimizacja miejsc
        val placesSnap = firestore.collection(FirestoreCollections.PLACES)
            .whereEqualTo("ownerUserId", uid)
            .get()
            .await()
        placesSnap.documents.forEach { doc ->
            doc.reference.update(mapOf("ownerUserId" to "")).await()
        }

        // 3) Doc /users/{uid}
        privateProfileRef(uid)
            .delete()
            .await()

        privateMessagingRef(uid)
            .delete()
            .await()

        firestore.collection(FirestoreCollections.USERS)
            .document(uid)
            .delete()
            .await()

        // 4) Avatar w Storage (best-effort)
        runCatching {
            firebaseStorage.reference
                .child("avatars/$uid/avatar.jpg")
                .delete()
                .await()
        }.onFailure { logFailure("deleteAvatar", it) }

        // 5) Konto Auth
        user.delete().await()
        clearLocalSessionState()
    }

    // --- helpers ---

    private suspend fun signOutAndClearLocalSessionState() {
        firebaseAuth.signOut()
        clearLocalSessionState()
    }

    private suspend fun clearLocalSessionState() {
        database.userDao().clearAll()
        clearRoomCache()
        clearWidgetLocationState()
    }

    private suspend fun clearRoomCache() {
        runCatching {
            withContext(Dispatchers.IO) {
                database.clearAllTables()
            }
        }.onFailure { error ->
            Timber.w(error, "Failed to clear Room cache during auth cleanup")
        }
    }

    private suspend fun clearWidgetLocationState() {
        runCatching {
            appContext.getSharedPreferences(NearbyPlacesWidget.LOCATION_PREFS, Context.MODE_PRIVATE)
                .edit()
                .remove(NearbyPlacesWidget.KEY_LAST_LAT)
                .remove(NearbyPlacesWidget.KEY_LAST_LNG)
                .apply()
            NearbyPlacesWidget().updateAll(appContext)
        }.onFailure { error ->
            Timber.w(error, "Failed to clear widget location state during auth cleanup")
        }
    }

    override suspend fun recordBadgesEarned(
        badgeNames: List<String>
    ): OpResult<Unit> = try {
        if (badgeNames.isEmpty()) {
            OpResult.success(Unit)
        } else {
            val firebaseUser = firebaseAuth.currentUser
                ?: error("No signed-in user")

            val docRef = firestore.collection(FirestoreCollections.USERS)
                .document(firebaseUser.uid)
            firestore.writeOnServer(docRef) { transaction, current ->
                // Zostaje data pierwszego zdobycia, także gdy konto działa na dwóch telefonach.
                val existing = (current.get("badgeEarnedAt") as? Map<*, *>).orEmpty()
                val now = System.currentTimeMillis()
                val updates = badgeNames
                    .filter { it !in existing }
                    .associate { name -> "badgeEarnedAt.$name" to now }
                // Tylko `update` rozumie kropkę jako pole w mapie; `set` z merge tworzyło osobne pole z kropką.
                if (updates.isNotEmpty()) transaction.update(docRef, updates)
            }
            OpResult.success(Unit)
        }
    } catch (e: Exception) {
        logFailure("recordBadgesEarned", e)
        OpResult.failure(e)
    }

    override suspend fun acceptTos(): OpResult<Unit> = try {
        val uid = firebaseAuth.currentUser?.uid
            ?: error("No signed-in user")
        
        val now = System.currentTimeMillis()
        
        // 1. Update Firestore
        firestore.collection(FirestoreCollections.USERS)
            .document(uid)
            .update("tosAcceptedAtMillis", now)
            .await()
            
        // 2. Update local cache immediately to prevent dialog from reappearing on restart
        val localUser = database.userDao().getById(uid)
        if (localUser != null) {
            database.userDao().upsert(localUser.copy(tosAcceptedAtMillis = now))
        }
            
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("acceptTos", e)
        OpResult.failure(e)
    }

    /**
     * Lowercase nazwy użytkownika dla case-insensitive zapytań w Firestore.
     *
     * Trim + locale `pl_PL`, żeby polskie znaki (Ą/Ć/Ę/Ł/Ń/Ó/Ś/Ź/Ż) zostały
     * znormalizowane spójnie z [com.kidzone.utils.TextNormalization]. Dla
     * pustego inputa zwraca pusty string - nie zapisujemy w bazie "ducha"
     * (puste `nameLowercase` w Firestore nie matchuje żadnemu zapytaniu
     * `whereEqualTo("nameLowercase", X)`).
     */
    private fun String.toUserNameLowercase(): String =
        trim().lowercase(Locale("pl", "PL"))

    /**
     * True gdy istnieje inny użytkownik z taką samą lowercase nazwą.
     *
     * Wymaga, by aktualnie wołający był zalogowany - reguły Firestore
     * dla `users` mają `read: if isSignedIn()`. W praktyce wołamy z
     * - register (po `createUserWithEmailAndPassword` user już jest signed-in),
     * - updateUserProfile (zalogowany z definicji).
     *
     * @param excludeUid pominąć dokument o tym uid - używane przy edycji
     *   profilu, żeby user mógł zachować tę samą nazwę.
     *
     * Korzysta wyłącznie z indeksowanego pola `nameLowercase` w Firestore.
     * Legacy fallback (full-scan do 500 doców) został usunięty — pole
     * `nameLowercase` jest backfillowane przez [ensureUserDoc] przy każdym
     * logowaniu, więc po czasie migracja jest kompletna.
     *
     * Jeśli w bazie nadal istnieją użytkownicy bez `nameLowercase` (nigdy
     * się nie zalogowali po wdrożeniu backfillu), ich nazwy NIE będą
     * chronione przez ten check — akceptowalne ryzyko vs. koszt full-scan.
     *
     * Best-effort: błąd Firestore traktujemy jako "nie wiemy, puszczamy"
     * zamiast blokować rejestrację.
     */
    private suspend fun isUsernameTaken(
        nameLowercase: String,
        excludeUid: String?
    ): Boolean {
        if (nameLowercase.isBlank()) return false
        return try {
            val snapshot = firestore.collection(FirestoreCollections.USERS)
                .whereEqualTo("nameLowercase", nameLowercase)
                .limit(2)
                .get()
                .await()
            snapshot.documents.any { it.id != excludeUid }
        } catch (e: Exception) {
            logFailure("isUsernameTaken", e)
            false
        }
    }

    /**
     * Upewnia się, że istnieje dokument w `users/{uid}` dla zalogowanego usera.
     *
     * Jeśli doc już istnieje – sprawdzamy też, czy ma uzupełnione pole
     * [UserDto.nameLowercase] i ewentualnie je dorzucamy (backfill dla
     * legacy doców sprzed wprowadzenia tego pola). Inne pola zostają
     * nietknięte, żeby nie nadpisać zmienionego przez usera display name.
     *
     * Jeśli go brak – tworzy go z danych z [FirebaseUser]. Liczniki
     * (`placesAddedCount`, `reviewsCount`) zostawiamy domyślne (0) z [UserDto].
     *
     * Ta metoda jest najtańszą formą self-healingu po stronie klienta:
     * jeden read + warunkowy write. Wywoływana po pomyślnym `signInWith…`.
     * Błędy zapisu są logowane, ale nie blokują logowania.
     */
    private suspend fun ensureUserDoc(firebaseUser: FirebaseUser) {
        val docRef = firestore.collection(FirestoreCollections.USERS)
            .document(firebaseUser.uid)
        val privateRef = privateProfileRef(firebaseUser.uid)
        try {
            val snap = docRef.get().await()
            val now = System.currentTimeMillis()
            if (!snap.exists()) {
                val displayName = firebaseUser.displayName.orEmpty().take(AppConfig.USER_NAME_MAX_LENGTH)
                val userDto = UserDto(
                    id = firebaseUser.uid,
                    name = displayName,
                    nameLowercase = displayName.toUserNameLowercase(),
                    avatarUrl = firebaseUser.photoUrl?.toString(),
                    createdAtMillis = now
                )
                val privateDto = UserPrivateDto(
                    userId = firebaseUser.uid,
                    email = firebaseUser.email.orEmpty(),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
                val batch = firestore.batch()
                batch.set(docRef, userDto.toPublicFirestoreMap())
                batch.set(privateRef, privateDto)
                batch.commit().await()
            } else {
                // Backfill `nameLowercase` jeśli stary doc go nie ma (a jest
                // niepuste `name`). Idempotentne - jak już jest wypełnione,
                // nie generuje write'a.
                val existingNameLc = snap.getString("nameLowercase").orEmpty()
                val existingName = snap.getString("name").orEmpty()
                
                if (existingNameLc.isBlank() && existingName.isNotBlank()) {
                    docRef.set(
                        mapOf("nameLowercase" to existingName.toUserNameLowercase()),
                        SetOptions.merge()
                    ).await()
                }
                ensurePrivateProfile(firebaseUser, snap)
            }
        } catch (e: Exception) {
            logFailure("ensureUserDoc", e)
            // Świadomie tłumimy: brak doca w users to *nie* powód, by uniemożliwić
            // logowanie. Liczniki w rankingu zadziałają i tak (set+merge w
            // FirestorePlaceRepository / FirestoreReviewRepository tworzy
            // minimalny doc), a przy najbliższej okazji zalogowania spróbujemy
            // uzupełnić ponownie.
        }
    }

    private suspend fun ensurePrivateProfile(
        firebaseUser: FirebaseUser,
        publicSnap: com.google.firebase.firestore.DocumentSnapshot
    ) {
        val privateRef = privateProfileRef(firebaseUser.uid)
        val privateSnap = privateRef.get().await()
        val authEmail = firebaseUser.email.orEmpty()
        if (privateSnap.exists()) {
            if (authEmail.isNotBlank() && privateSnap.getString("email") != authEmail) {
                privateRef.set(
                    mapOf(
                        "email" to authEmail,
                        "updatedAtMillis" to System.currentTimeMillis()
                    ),
                    SetOptions.merge()
                ).await()
            }
            migrateLegacyFcmTokens(firebaseUser.uid, publicSnap)
            return
        }

        val createdAtMillis = publicSnap.getLong("createdAtMillis") ?: System.currentTimeMillis()
        val privateDto = UserPrivateDto(
            userId = firebaseUser.uid,
            email = authEmail.ifBlank { publicSnap.getString("email").orEmpty() },
            firstName = publicSnap.getString("firstName").orEmpty(),
            lastName = publicSnap.getString("lastName").orEmpty(),
            emailNotificationsEnabled = publicSnap.getBoolean("emailNotificationsEnabled") ?: true,
            createdAtMillis = createdAtMillis,
            updatedAtMillis = System.currentTimeMillis()
        )
        privateRef.set(privateDto).await()
        migrateLegacyFcmTokens(firebaseUser.uid, publicSnap)
    }

    /**
     * Migracja: jeśli publiczny dokument users/{uid} nadal zawiera pole
     * `fcmTokens` (legacy sprzed przeniesienia do private/messaging),
     * przenosimy tokeny do subdoc `private/messaging` i usuwamy z publicznego.
     *
     * Idempotentne — jeśli pole nie istnieje lub jest puste, nie generuje write'ów.
     * Best-effort: błędy są tłumione, żeby nie blokować logowania.
     */
    @Suppress("UNCHECKED_CAST")
    private suspend fun migrateLegacyFcmTokens(
        uid: String,
        publicSnap: com.google.firebase.firestore.DocumentSnapshot
    ) {
        try {
            val legacyTokens = publicSnap.get("fcmTokens") as? List<String>
            if (legacyTokens.isNullOrEmpty()) return

            val messagingRef = privateMessagingRef(uid)
            val docRef = firestore.collection(FirestoreCollections.USERS).document(uid)

            val batch = firestore.batch()
            batch.set(
                messagingRef,
                mapOf(
                    "userId" to uid,
                    "fcmTokens" to com.google.firebase.firestore.FieldValue.arrayUnion(*legacyTokens.toTypedArray()),
                    "updatedAtMillis" to System.currentTimeMillis()
                ),
                SetOptions.merge()
            )
            batch.update(docRef, "fcmTokens", com.google.firebase.firestore.FieldValue.delete())
            batch.commit().await()
        } catch (e: Exception) {
            logFailure("migrateLegacyFcmTokens", e)
            // Best-effort: nie blokujemy logowania przy błędzie migracji.
            // CF getFcmTokens() też ma fallback do legacy, więc push nadal działa.
        }
    }

    private fun privateProfileRef(userId: String) =
        firestore.collection(FirestoreCollections.USERS)
            .document(userId)
            .collection("private")
            .document("profile")

    private fun privateMessagingRef(userId: String) =
        firestore.collection(FirestoreCollections.USERS)
            .document(userId)
            .collection("private")
            .document("messaging")

    private fun FirebaseUser.toDomain(): User = User(
        id = uid,
        name = displayName.orEmpty(),
        email = email.orEmpty(),
        avatarUrl = photoUrl?.toString()
    )

    private fun FirebaseUser.canUseAppSession(): Boolean {
        val providerIds = providerData.map { it.providerId }.toSet()
        val isPasswordUser = EmailAuthProvider.PROVIDER_ID in providerIds
        val isGoogleUser = GoogleAuthProvider.PROVIDER_ID in providerIds
        return !isPasswordUser || isGoogleUser || isEmailVerified
    }

    /**
     * Sprawdza czy konto użytkownika jest zablokowane.
     * Jeśli tak — wylogowuje i rzuca [AuthException.AccountBanned].
     */
    private suspend fun checkBanStatus(userId: String) {
        try {
            val snap = firestore.collection(FirestoreCollections.USERS)
                .document(userId).get().await()
            if (!snap.exists()) return
            val bannedUntil = snap.getLong("bannedUntilMillis") ?: 0L
            if (bannedUntil == 0L) return

            val isBanned = bannedUntil == -1L || bannedUntil > System.currentTimeMillis()
            if (isBanned) {
                val reasonCode = snap.getString("banReason") ?: "OTHER"
                val reasonRes = mapBanReasonCode(reasonCode)
                val banException = createBanException(bannedUntil, reasonRes)

                signOutAndClearLocalSessionState()
                throw banException
            }
        } catch (e: AuthException.AccountBanned) {
            throw e
        } catch (e: Exception) {
            // Bezpieczeństwo: jeśli nie możemy sprawdzić statusu bana (np. timeout),
            // lepiej zablokować dostęp niż ryzykować wpuszczenie zbanowanego usera.
            // Wyjątek: pozwalamy tylko na błąd braku dokumentu (nowy user).
            if (e.message?.contains("NOT_FOUND") == true) return
            throw AuthException.Network(e)
        }
    }

    private fun mapBanReasonCode(code: String): Int = when (code.uppercase()) {
        "SPAM" -> R.string.ban_reason_spam
        "ABUSE" -> R.string.ban_reason_abuse
        "FRAUD" -> R.string.ban_reason_fraud
        "TERMS_VIOLATION" -> R.string.ban_reason_terms_violation
        else -> R.string.ban_reason_other
    }

    private fun createBanException(bannedUntil: Long, reasonRes: Int): AuthException.AccountBanned {
        return if (bannedUntil == -1L) {
            AuthException.AccountBanned(
                resId = R.string.ban_permanent,
                banReasonRes = reasonRes
            )
        } else {
            val date = java.text.SimpleDateFormat("dd.MM.yyyy HH:mm", java.util.Locale.getDefault())
                .format(java.util.Date(bannedUntil))
            AuthException.AccountBanned(
                resId = R.string.ban_temporary,
                banArgs = arrayOf(date),
                banReasonRes = reasonRes
            )
        }
    }

    /**
     * Uruchamia [block] wewnatrz try/catch i mapuje wyjatki Firebase na
     * dziedzinowe [AuthException]. Pozwala miec czyste `runFirebase { ... }`
     * w kazdej metodzie repo.
     */
    @Suppress("SwallowedException")
    private inline fun <T> runFirebase(operation: String, block: () -> T): OpResult<T> = try {
        OpResult.success(block())
    } catch (e: AuthException) {
        // Domain error rzucony przez nas (np. UsernameAlreadyTaken z
        // registerWithEmail). Przepuszczamy bez wrapowania w Network,
        // żeby UI dostał typowany błąd.
        logFailure(operation, e)
        OpResult.failure(e)
    } catch (e: FirebaseAuthInvalidUserException) {
        OpResult.failure(AuthException.UserNotFound)
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        // Firebase rzuca to dla zlego hasla ORAZ dla niepoprawnego formatu e-maila.
        val message = e.message.orEmpty().lowercase()
        if (message.contains("email")) {
            OpResult.failure(AuthException.InvalidEmail)
        } else {
            OpResult.failure(AuthException.InvalidCredentials)
        }
    } catch (e: FirebaseAuthUserCollisionException) {
        OpResult.failure(AuthException.EmailAlreadyInUse)
    } catch (e: FirebaseAuthWeakPasswordException) {
        OpResult.failure(AuthException.WeakPassword)
    } catch (e: FirebaseTooManyRequestsException) {
        OpResult.failure(AuthException.TooManyAttempts)
    } catch (e: Exception) {
        logFailure(operation, e)
        OpResult.failure(AuthException.Network(e))
    }
}
