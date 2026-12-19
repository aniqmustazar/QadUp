// web-push 4 ships no types; only what the worker calls.
declare module 'web-push' {
  export function sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: { TTL: number; urgency: 'high'; vapidDetails: { subject: string; publicKey: string; privateKey: string } },
  ): Promise<{ statusCode: number }>;
}
