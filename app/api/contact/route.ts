// app/api/contact/route.ts
import { NextRequest, NextResponse } from "next/server";
import { sendContactMail } from "@/lib/contact-mail";
import { writeClient } from "@/sanity/lib/write-client";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json().catch(() => null);

        if (!body || typeof body !== "object") {
            return NextResponse.json(
                { error: "Invalid request body" },
                { status: 400 }
            );
        }

        const name = String(body.name ?? "").trim();
        const email = String(body.email ?? "").trim();
        const message = String(body.message ?? "").trim();

        if (!name || !email || !message) {
            return NextResponse.json(
                { error: "Name, email and message are required" },
                { status: 400 }
            );
        }

        // 1) Store in Sanity
        try {
            await writeClient.create({
                _type: "contactSubmission",
                name,
                email,
                message,
                submittedAt: new Date().toISOString(),
            });
        } catch (err) {
            console.error("[CONTACT] Failed to write to Sanity", err);
            // still continue to try email, but report failure overall
        }

        try {
            await sendContactMail("Contact form", {
                replyTo: email,
                subject: `New contact from ${name}`,
                text: `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`,
                html: `
            <p><strong>Name:</strong> ${name}</p>
            <p><strong>Email:</strong> ${email}</p>
            <p><strong>Message:</strong></p>
            <p>${message.replace(/\n/g, "<br />")}</p>
          `,
            });
        } catch (err) {
            console.error("[CONTACT] Failed to send email", err);
        }

        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error("[CONTACT] Unexpected error", err);
        return NextResponse.json(
            { error: "Internal server error" },
            { status: 500 }
        );
    }
}
