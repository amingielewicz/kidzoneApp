import { Box, Typography } from '@mui/material';
import { AnyReport, ReportKind, Review } from '../../types';

interface ReportSubjectProps {
  kind: ReportKind;
  report: AnyReport;
  /** Nazwa miejsca albo użytkownika. */
  name?: string;
  review?: Review | null;
}

/** Czego dotyczy zgłoszenie, w komórce tabeli. */
export function ReportSubject({ kind, report, name, review }: ReportSubjectProps) {
  if (kind === 'photo') {
    return report.photoUrl ? (
      <Box
        component="img"
        src={report.photoUrl}
        alt="Zgłoszone zdjęcie"
        loading="lazy"
        sx={{ display: 'block', width: 56, height: 56, objectFit: 'cover', borderRadius: 1.5 }}
      />
    ) : (
      <>Zdjęcie usunięte</>
    );
  }
  if (kind === 'review') {
    if (review === undefined) return <>…</>;
    if (review === null) return <>Opinia usunięta</>;
    return (
      <Box sx={{ maxWidth: 320 }}>
        <Typography variant="body2" fontWeight={600} noWrap>
          {review.comment || 'Bez komentarza'}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {review.authorName || 'Anonim'} · {review.rating}/5
        </Typography>
      </Box>
    );
  }
  return (
    <Typography variant="body2" fontWeight={600}>
      {name ?? '…'}
    </Typography>
  );
}
