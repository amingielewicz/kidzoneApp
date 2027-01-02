// --- Place ---
export interface Place {
  id: string;
  name: string;
  description: string;
  category: PlaceCategory;
  latitude: number;
  longitude: number;
  address: string;
  amenities: string[];
  photoUrls: string[];
  ownerUserId: string;
  averageRating: number;
  reviewsCount: number;
  createdAtMillis: number;
  geohash?: string;
}

export type PlaceCategory =
  | 'PLAYGROUND'
  | 'PLAY_ROOM'
  | 'CAFE'
  | 'RESTAURANT'
  | 'PARK'
  | 'ATTRACTION'
  | 'OTHER';

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  PLAYGROUND: 'Plac zabaw',
  PLAY_ROOM: 'Sala zabaw',
  CAFE: 'Kawiarnia rodzinna',
  RESTAURANT: 'Restauracja',
  PARK: 'Park',
  ATTRACTION: 'Atrakcja',
  OTHER: 'Inne',
};

// --- Review ---
export interface Review {
  id: string;
  placeId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  photoUrls: string[];
  createdAtMillis: number;
}

// --- User ---
export interface AppUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  placesAddedCount: number;
  reviewsCount: number;
  createdAtMillis: number;
  role?: string; // z kolekcji user_roles, nie z publicznego profilu
  bannedUntilMillis?: number; // -1 = permanent, timestamp = temporary
  banReason?: string;
}

// --- Reports ---
export type PlaceReportReason =
  | 'NOT_EXISTS'
  | 'INAPPROPRIATE'
  | 'DUPLICATE'
  | 'FALSE_DATA'
  | 'OTHER';

export const PLACE_REPORT_REASON_LABELS: Record<PlaceReportReason, string> = {
  NOT_EXISTS: 'Miejsce nie istnieje / zamknięte',
  INAPPROPRIATE: 'Nieodpowiednia treść',
  DUPLICATE: 'Duplikat innego miejsca',
  FALSE_DATA: 'Fałszywe dane',
  OTHER: 'Inne',
};

export type ReviewReportReason = 'SPAM' | 'OFFENSIVE' | 'FALSE_INFO' | 'NOT_RELEVANT' | 'OTHER';

export const REVIEW_REPORT_REASON_LABELS: Record<ReviewReportReason, string> = {
  SPAM: 'Spam / reklama',
  OFFENSIVE: 'Obraźliwa treść',
  FALSE_INFO: 'Fałszywe informacje',
  NOT_RELEVANT: 'Nie dotyczy tego miejsca',
  OTHER: 'Inne',
};

export type PhotoReportReason =
  | 'INAPPROPRIATE'
  | 'NOT_RELEVANT'
  | 'COPYRIGHT'
  | 'OFFENSIVE'
  | 'OTHER';

export const PHOTO_REPORT_REASON_LABELS: Record<PhotoReportReason, string> = {
  INAPPROPRIATE: 'Nieodpowiednia treść',
  NOT_RELEVANT: 'Niezwiązane z miejscem',
  COPYRIGHT: 'Narusza prawa autorskie',
  OFFENSIVE: 'Obraźliwe / wulgarne',
  OTHER: 'Inne',
};

export type UserReportReason =
  | 'HARASSMENT'
  | 'SPAM'
  | 'IMPERSONATION'
  | 'INAPPROPRIATE_PROFILE'
  | 'OTHER';

export const USER_REPORT_REASON_LABELS: Record<UserReportReason, string> = {
  HARASSMENT: 'Nękanie lub obrażanie innych',
  SPAM: 'Spam / reklama',
  IMPERSONATION: 'Podszywanie się pod kogoś',
  INAPPROPRIATE_PROFILE: 'Nieodpowiednia nazwa lub zdjęcie',
  OTHER: 'Inne',
};

export type ReportStatus = 'pending' | 'resolved' | 'dismissed';

export const REPORT_KINDS = ['place', 'review', 'photo', 'user'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_COLLECTIONS: Record<ReportKind, string> = {
  place: 'place_reports',
  review: 'review_reports',
  photo: 'photo_reports',
  user: 'user_reports',
};

/** Zgłoszenie dowolnego rodzaju; pole z ID zgłoszonej treści zależy od rodzaju. */
export interface AnyReport {
  id: string;
  reporterId: string;
  reason: string;
  comment?: string;
  status: ReportStatus;
  createdAtMillis: number;
  placeId?: string;
  reviewId?: string;
  photoUrl?: string;
  reportedUserId?: string;
}

const REASON_LABELS: Record<ReportKind, Record<string, string>> = {
  place: PLACE_REPORT_REASON_LABELS,
  review: REVIEW_REPORT_REASON_LABELS,
  photo: PHOTO_REPORT_REASON_LABELS,
  user: USER_REPORT_REASON_LABELS,
};

export function reasonLabel(kind: ReportKind, reason: string): string {
  return REASON_LABELS[kind][reason] ?? (reason || '—');
}

// --- Place Change Requests ---
export type MessageStatus = 'new' | 'done';

/** Wiadomość z formularza kontaktowego w aplikacji. */
export interface ContactMessage {
  id: string;
  reporterId: string;
  reporterName?: string;
  reporterEmail?: string;
  subject: string;
  message: string;
  status: MessageStatus;
  /** Czy powiadomienie o wiadomości dotarło na skrzynkę administratora. */
  emailStatus?: 'pending' | 'sent' | 'failed' | 'skipped';
  createdAtMillis: number;
  resolvedAtMillis?: number | null;
  replies?: MessageReply[];
}

export type ReplyLanguage = 'pl' | 'en';

export interface MessageReply {
  text: string;
  sentAtMillis: number;
  /** Brak w odpowiedziach sprzed wyboru języka. */
  language?: ReplyLanguage;
  /** Same nazwy; pliki są tylko w wysłanym e-mailu. */
  attachments?: string[];
}

export interface PlaceChangeRequest {
  id: string;
  placeId: string;
  requesterId: string;
  type: 'EDIT' | 'LOCATION';
  changes: Record<string, unknown>;
  comment?: string;
  status: ReportStatus;
  createdAtMillis: number;
  resolvedAtMillis?: number;
}
