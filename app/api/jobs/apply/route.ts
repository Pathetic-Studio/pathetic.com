import { z } from "zod";
import { OPEN_JOBS } from "@/components/jobs/jobs-data";
import { BREAKOUT_JOBS } from "@/components/jobs/breakout/preview-jobs";
import { postingSource } from "@/components/jobs/breakout/noticeboard-postings";
import { sendContactMail } from "@/lib/contact-mail";
import { JOB_APPLICATION_LIMITS, JOB_PORTFOLIO_MAX_BYTES } from "@/lib/job-application-fields";

export const runtime = "nodejs";

const internalJobs = [...OPEN_JOBS, ...BREAKOUT_JOBS].filter(role => postingSource(role) === "pathetic");
const requestLimit = JOB_PORTFOLIO_MAX_BYTES + 128 * 1024;
const tooLarge = "Please use a portfolio or CV of 3 MB or less.";
const invalidFile = "Please upload a PDF, DOC, DOCX, JPG or PNG file.";

function error(message: string, status = 400) {
    return Response.json({ error: message }, { status });
}

function textField(form: FormData, key: string) {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
}

function attachmentType(filename: string, data: Buffer) {
    const extension = filename.split(".").pop()?.toLowerCase();
    switch (extension) {
        case "pdf":
            return data.subarray(0, 5).toString() === "%PDF-" && "application/pdf";
        case "doc":
            return data.subarray(0, 8).toString("hex") === "d0cf11e0a1b11ae1" && "application/msword";
        case "docx":
            return data.subarray(0, 4).toString("hex") === "504b0304" && data.includes("word/document.xml")
                && "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        case "png":
            return data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && "image/png";
        case "jpg":
        case "jpeg":
            return data.subarray(0, 3).toString("hex") === "ffd8ff" && "image/jpeg";
    }
}

export async function POST(request: Request) {
    const contentType = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data\s*;/i.test(contentType) || !request.body) {
        return error("Please submit the application form.", 415);
    }
    if (Number(request.headers.get("content-length")) > requestLimit) return error(tooLarge, 413);

    // Count the stream as well, since chunked uploads have no Content-Length.
    let received = 0;
    const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            received += chunk.byteLength;
            if (received > requestLimit) throw new RangeError("Application upload too large");
            controller.enqueue(chunk);
        },
    }));
    let form: FormData;
    try {
        form = await new Response(limited, { headers: { "content-type": contentType } }).formData();
    } catch {
        return received > requestLimit ? error(tooLarge, 413) : error("Could not read the application form.");
    }

    const slug = textField(form, "job");
    const job = internalJobs.find(role => role.slug === slug);
    if (!job) return error("This role does not accept applications here.", 404);
    const name = textField(form, "name");
    const email = textField(form, "email");
    const link = textField(form, "link");
    const reasons = textField(form, "reasons");
    if (!name || name.length > JOB_APPLICATION_LIMITS.name || /[\r\n]/.test(name)) {
        return error("Please enter your name.");
    }
    if (email.length > JOB_APPLICATION_LIMITS.email || !z.email().safeParse(email).success) {
        return error("Please enter a valid email address.");
    }
    if (!reasons || reasons.length > JOB_APPLICATION_LIMITS.reasons) {
        return error("Please enter your five reasons within the form’s character limit.");
    }
    if (link && (link.length > JOB_APPLICATION_LIMITS.link || !z.httpUrl().safeParse(link).success)) {
        return error("Please enter a valid LinkedIn, social or portfolio URL.");
    }

    const file = form.get("portfolio");
    if (typeof file === "string") return error(invalidFile);
    const hasFile = file !== null && (file.name !== "" || file.size > 0);
    if (!link && !hasFile) return error("Please add a link or upload a portfolio or CV.");

    let attachment;
    if (hasFile) {
        if (file.size > JOB_PORTFOLIO_MAX_BYTES) return error(tooLarge, 413);
        const content = Buffer.from(await file.arrayBuffer());
        const filename = file.name.split(/[/\\]/).pop()?.replace(/[\x00-\x1f\x7f]/g, "").trim();
        const contentType = filename && attachmentType(filename, content);
        if (!filename || filename.length > 255 || !contentType) return error(invalidFile);
        attachment = { filename, content, contentType, contentDisposition: "attachment" as const };
    }

    try {
        await sendContactMail("PATHETIC Jobs", {
            replyTo: email,
            subject: `Job application — ${job.title}`,
            text: [
                `Role: ${job.title}`, `Name: ${name}`, `Email: ${email}`,
                ...(link ? [`LinkedIn / social / portfolio: ${link}`] : []),
                "", "Give us five reasons why you’re the right person for this role.", reasons,
            ].join("\n"),
            attachments: attachment ? [attachment] : undefined,
        });
    } catch {
        console.error("[JOBS] Application email could not be delivered to the contact inbox");
        return error("Your application couldn’t be sent. Please try again.", 503);
    }
    return Response.json({ ok: true });
}
