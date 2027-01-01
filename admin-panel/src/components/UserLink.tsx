import { Link } from 'react-router-dom';
import { DELETED_USER } from '../services/lookups';

interface UserLinkProps {
  id?: string;
  /** `undefined`, dopóki nazwa się nie wczyta. */
  name?: string;
}

/** Nazwa prowadząca do tej osoby w zakładce Użytkownicy. Usunięte konto zostaje zwykłym tekstem. */
export function UserLink({ id, name }: UserLinkProps) {
  if (!id || name === DELETED_USER) return <>{name ?? DELETED_USER}</>;
  return <Link to={`/users?q=${encodeURIComponent(id)}`}>{name ?? '…'}</Link>;
}
