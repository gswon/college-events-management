/** Opens the password recovery UI from the login screen without changing its layout. */
let listener: (() => void) | null = null;

export function requestPasswordRecovery(): void {
  listener?.();
}

export function subscribePasswordRecovery(onOpen: () => void): () => void {
  listener = onOpen;
  return () => {
    if (listener === onOpen) listener = null;
  };
}
