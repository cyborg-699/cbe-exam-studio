# CBE Exam Studio — Simple Edition

A lightweight first version focused on the core job: accept examination requests, let the administrator generate and review a paper, confirm payment, and release two printable PDFs.

## What it does

### Customer
- Submit an exam request (any customer can use the portal).
- Select CBE grade PP1–Grade 12, learning area, term, exam type, difficulty, question count and answer format.
- Specify which question numbers should be multiple choice when using a mixed paper.
- Receive a private request code and access key.
- Contact the administrator through WhatsApp.
- Track the request and download the two PDFs after the administrator grants access.

### Administrator
- Sign in using credentials set in `.env`.
- View requests and confirm payments manually.
- Generate an examination for a request or create one directly.
- Edit questions, answers, marking guidance and marks.
- Grant customer downloads or choose assisted printing.
- Reopen and duplicate saved examinations.

### Two PDFs
1. Examination paper.
2. Answer sheet with correct answers, marking guidance, learner score table and EE1–BE2 scoring bands with marks ranges calculated from the paper's total.

No school or institution field is included. Documents can be printed or saved as PDFs and used offline.

## Quick start on Windows

Requirements: Node.js 22 LTS or newer. No Chromium or browser download is required.

1. Extract this ZIP.
2. Double-click `setup-windows.bat`.
3. Edit `.env` when Notepad opens. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, and `WHATSAPP_NUMBER`.
4. Double-click `start-windows.bat`.
5. Open http://localhost:3000.

To start it later, run `npm start` in the project folder. Closing the terminal stops the local server, but does not uninstall anything.

## AI generation

Without `OPENAI_API_KEY`, the generator uses basic editable sample templates for testing. Add an OpenAI API key to the backend `.env` to enable AI-generated draft questions. Review all questions and answers before sharing them. The API key is private and must never be added to frontend code or GitHub.

## Imports and website reading

This simple edition does not install Chromium. An optional lightweight reader can fetch publicly accessible static HTML and text-based PDFs from sources you are authorized to process. It cannot execute JavaScript-heavy pages, sign into sites, bypass paywalls or read blocked documents. Scribd remains blocked. EasyElimu, KNEC and Quizmaster require appropriate written permission before their domains are allow-listed. Upload an authorized PDF or DOCX when web extraction is not suitable.

The scanner is optional and is not needed for creating, reviewing, approving or printing examinations.

## Publish it as an online website (no localhost required)

The full app runs on Render, while GitHub stores the code. Follow the step-by-step guide in [DEPLOY_ONLINE.md](DEPLOY_ONLINE.md). The included `render.yaml` deploys the Node.js backend, serves the website, runs a health check, and mounts persistent storage at `/app/storage`.

Do not use GitHub Pages for the full app: it cannot run this Node.js backend. Do not deploy the JSON-file-backed app on a Render Free web service for real customers because its filesystem is ephemeral and Free services cannot attach persistent disks. The included production Blueprint uses a paid Starter service plus a 1 GB persistent disk. Check current pricing before deployment.

## Current project layout

```text
cbe-exam-studio/
├── public/
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── app.js
│       ├── api.js
│       ├── helpers.js
│       ├── grading.js
│       └── pdf.js
├── server/
│   ├── server.js
│   ├── store.js
│   ├── grading.js
│   ├── exam-generator.js
│   └── website-scanner.js
├── storage/
├── package.json
├── setup-windows.bat
├── start-windows.bat
├── Dockerfile
└── render.yaml
```
