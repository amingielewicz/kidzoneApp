package com.kidzone.testutil

import com.google.android.gms.tasks.Tasks
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Transaction
import io.mockk.every
import io.mockk.mockk

/** Wykonuje transakcje Firestore od razu na zwróconej atrapie; czytane dokumenty domyślnie nie istnieją. */
fun FirebaseFirestore.runsTransactions(documentExists: Boolean = false): Transaction {
    val transaction = mockk<Transaction>(relaxed = true)
    val current = mockk<DocumentSnapshot>()
    every { current.exists() } returns documentExists
    every { current.toObject(any<Class<*>>()) } returns null
    every { transaction.get(any()) } returns current
    every { runTransaction(any<Transaction.Function<Any>>()) } answers {
        Tasks.forResult(firstArg<Transaction.Function<Any>>().apply(transaction))
    }
    return transaction
}

/** Transakcja kończy się błędem, jak bez sieci. */
fun FirebaseFirestore.failsTransactions(error: Exception) {
    every { runTransaction(any<Transaction.Function<Any>>()) } returns Tasks.forException(error)
}
