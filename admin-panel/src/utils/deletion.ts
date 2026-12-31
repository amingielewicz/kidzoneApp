/**
 * Usuwa treść przez Cloud Function. Funkcja może zwrócić błąd już po usunięciu (np. gdy nie wyśle
 * e-maila), dlatego po błędzie sprawdzamy stan w bazie. Rzuca, gdy treść nadal istnieje.
 */
export async function deleteAndVerify(
  remove: () => Promise<unknown>,
  isGone: () => Promise<boolean>,
): Promise<void> {
  try {
    await remove();
  } catch (err) {
    if (!(await isGone())) throw err;
    console.warn('Deleted, but the function reported an error:', err);
  }
}
