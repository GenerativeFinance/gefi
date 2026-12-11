import { validReportId } from "../requestSecurity";
import path from "path";
import fs from "fs/promises";
import puppeteer from "puppeteer";
import { uploadBufferToS3, getSignedUrlForKey, isS3Configured } from "../services/s3";

const OUTPUT_DIR = path.join(process.cwd(), "storage", "reports");

type JobPayload = {
  reportId: string;
  templateId?: string;
  params?: any;
  ownerId?: string | null;
};

export async function processReportJob(payload: JobPayload, onProgress?: (percent: number) => void) {
  const reportId = payload.reportId;
  if (!validReportId(reportId)) throw new Error("Invalid report ID");
  const tmpDir = OUTPUT_DIR;
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    // The archive only ships the executive report. Never turn a request
    // parameter into a filename or render arbitrary HTML in the PDF worker.
    if (payload.templateId && payload.templateId !== "executive-report") {
      throw new Error("Unsupported report template");
    }
    const templatePath = path.join(process.cwd(), "server", "templates", "executive-report.html");
    const templateHtml = (await fs.readFile(templatePath, "utf8"))
      .replaceAll("{{reportName}}", "executive-report")
      .replaceAll("{{generatedAt}}", new Date().toISOString());

    onProgress && onProgress(20);

    // Launch Puppeteer
    const browser = await puppeteer.launch({
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      headless: true
    });

    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setContent(templateHtml, { waitUntil: "networkidle0", timeout: 120000 });

    const pdfBuffer = Buffer.from(await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "20mm", right: "12mm", bottom: "20mm", left: "12mm" },
    }));

    await browser.close();

    onProgress && onProgress(80);

    // Choose storage strategy based on S3 configuration
    let pdfPath: string | undefined;
    let s3Key: string | undefined;
    let signedUrl: string | undefined;

    if (isS3Configured()) {
      try {
        // Upload to S3
        s3Key = `reports/${reportId}/${Date.now()}-report.pdf`;
        await uploadBufferToS3(s3Key, pdfBuffer);
        signedUrl = await getSignedUrlForKey(s3Key, 3600); // 1 hour expiry
        console.log(`Report ${reportId} uploaded to S3: ${s3Key}`);
      } catch (s3Error) {
        console.warn(`S3 upload failed for ${reportId}, falling back to local storage:`, s3Error);
        // Fallback to local storage
        pdfPath = path.join(tmpDir, `report-${reportId}.pdf`);
        await fs.writeFile(pdfPath, pdfBuffer);
      }
    } else {
      // Local storage
      pdfPath = path.join(tmpDir, `report-${reportId}.pdf`);
      await fs.writeFile(pdfPath, pdfBuffer);
    }

    onProgress && onProgress(100);

    console.log(`Report generation completed for ${reportId}`);
    return {
      success: true,
      pdfUrl: signedUrl || `/api/reports/${reportId}/download`,
      pdfPath,
      s3Key,
      signedUrl,
    };
  } catch (err) {
    console.error("Report generation failed:", (err as Error).message);
    return { success: false, error: String(err) };
  }
}