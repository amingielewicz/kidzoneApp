// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { useToast } from './hooks/useToast';
import { PlacePhotos } from './pages/places/PlacePhotos';
import { ReportDialog } from './pages/reports/ReportDialog';
import { AnyReport, Place } from './types';

vi.mock('./services/firebase', () => ({ db: {}, auth: {} }));
vi.mock('./services/storage', () => ({ storage: {} }));
vi.mock('./services/cloudFunctions', () => ({ callFunction: vi.fn() }));
vi.mock('./hooks/useLookup', () => ({ useLookup: () => ({}) }));

afterEach(cleanup);

const report = { id: 'r1', status: 'pending', reporterId: 'u1' } as AnyReport;

function FailingReport() {
  const { showError, toast } = useToast();
  return (
    <ReportDialog
      kind="user"
      report={report}
      onClose={() => {}}
      onStatus={() => showError('Nie udało się.')}
      toast={toast}
    />
  );
}

it('exposes an error shown over an open dialog to screen readers', () => {
  render(<FailingReport />, { wrapper: MemoryRouter });
  fireEvent.click(screen.getByRole('button', { name: 'Odrzuć' }));

  // getByRole pomija elementy ukryte przez aria-hidden.
  const first = screen.getByRole('alert');
  expect(first.textContent).toContain('Nie udało się.');

  fireEvent.click(screen.getByRole('button', { name: 'Odrzuć' }));
  expect(screen.getByRole('alert')).not.toBe(first);
});

it('opens the photo picker from a real button, so Enter and Space work', () => {
  const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  render(
    <PlacePhotos
      place={{ id: 'p1', photoUrls: [] } as unknown as Place}
      editing
      onChanged={() => {}}
      onError={() => {}}
      ask={() => {}}
    />,
  );
  const button = screen.getByRole('button', { name: 'Dodaj zdjęcie' });
  expect(button.tagName).toBe('BUTTON');
  fireEvent.click(button);
  expect(pick).toHaveBeenCalledOnce();
});
