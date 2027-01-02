import { useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from '@mui/material';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import { ReplyLanguage } from '../../types';
import {
  ATTACHMENT_TYPES,
  attachmentsError,
  REPLY_MAX_LENGTH,
  ReplyDraft,
} from '../../utils/messages';

const FRAME: Record<ReplyLanguage, string> = {
  pl: '„Cześć…” i „Zespół kidZone”',
  en: '„Hi…” i „The kidZone team”',
};

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;

interface ReplyFormProps {
  draft: ReplyDraft;
  disabled: boolean;
  onChange: (draft: ReplyDraft) => void;
}

export function ReplyForm({ draft, disabled, onChange }: ReplyFormProps) {
  const input = useRef<HTMLInputElement>(null);
  const { text, language, files } = draft;
  const length = text.trim().length;
  const filesError = attachmentsError(files);

  return (
    <Box sx={{ mt: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <FormControl size="small" sx={{ width: 180 }} disabled={disabled}>
        <InputLabel id="reply-language">Język e-maila</InputLabel>
        <Select
          labelId="reply-language"
          label="Język e-maila"
          value={language}
          onChange={(e) => onChange({ ...draft, language: e.target.value as ReplyLanguage })}
        >
          <MenuItem value="pl">Polski</MenuItem>
          <MenuItem value="en">Angielski</MenuItem>
        </Select>
      </FormControl>
      <TextField
        label={language === 'en' ? 'Odpowiedź (po angielsku)' : 'Odpowiedź'}
        value={text}
        onChange={(e) => onChange({ ...draft, text: e.target.value })}
        error={length > REPLY_MAX_LENGTH}
        helperText={`${length}/${REPLY_MAX_LENGTH} · Dodamy ${FRAME[language]}. Twojego tekstu nie tłumaczymy.`}
        disabled={disabled}
        multiline
        minRows={4}
        maxRows={12}
        fullWidth
      />
      <Box display="flex" flexWrap="wrap" alignItems="center" gap={1}>
        <Button
          size="small"
          startIcon={<AttachFileIcon />}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          Dodaj załącznik
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={ATTACHMENT_TYPES}
          onChange={(e) => {
            onChange({ ...draft, files: [...files, ...Array.from(e.target.files ?? [])] });
            // Bez tego nie da się ponownie wybrać pliku usuniętego z listy.
            e.target.value = '';
          }}
        />
        {files.map((file, index) => (
          <Chip
            key={`${index}-${file.name}`}
            label={`${file.name} (${sizeLabel(file.size)})`}
            size="small"
            disabled={disabled}
            onDelete={() => onChange({ ...draft, files: files.filter((_, i) => i !== index) })}
          />
        ))}
      </Box>
      {filesError && <Alert severity="error">{filesError}</Alert>}
    </Box>
  );
}
