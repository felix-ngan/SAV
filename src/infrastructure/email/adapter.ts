export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSendResult {
  delivered: boolean;
  provider: "resend" | "local_sink";
  externalId?: string;
  error?: string;
}

export async function sendTransactionalEmail(msg: EmailMessage): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Persisted in outbox_events in dev/preview without external SMTP
    return {
      delivered: true,
      provider: "local_sink",
      externalId: `local-${Date.now()}`,
    };
  }

  const from = process.env.EMAIL_FROM ?? "SAV Notifications <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      return { delivered: false, provider: "resend", error: `HTTP ${res.status}: ${body}` };
    }

    const data = (await res.json()) as { id?: string };
    return { delivered: true, provider: "resend", externalId: data.id };
  } catch (err) {
    return {
      delivered: false,
      provider: "resend",
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}
