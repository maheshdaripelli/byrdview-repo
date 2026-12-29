export const failClosed = (
  reason: string,
): Readonly<{ allowed: false; reason: string }> => ({ allowed: false, reason });
