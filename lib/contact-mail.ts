import nodemailer, { type SendMailOptions } from "nodemailer";

type InboxMessage = Pick<SendMailOptions, "replyTo" | "subject" | "text" | "html" | "attachments">;

export async function sendContactMail(senderName: string, message: InboxMessage) {
    const { EMAIL_HOST, EMAIL_PORT, EMAIL_SECURE, EMAIL_USER, EMAIL_PASS } = process.env;
    if (!EMAIL_HOST || !EMAIL_PORT || !EMAIL_USER || !EMAIL_PASS) {
        throw new Error("Contact inbox SMTP is not configured");
    }

    const transport = nodemailer.createTransport({
        host: EMAIL_HOST,
        port: Number(EMAIL_PORT),
        secure: EMAIL_SECURE === "true",
        auth: { user: EMAIL_USER, pass: EMAIL_PASS },
    });

    return transport.sendMail({
        ...message,
        from: { name: senderName, address: EMAIL_USER },
        to: "be@pathetic.com",
        disableFileAccess: true,
        disableUrlAccess: true,
    });
}
