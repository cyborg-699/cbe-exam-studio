# Put CBE Exam Studio online (no localhost required)

This project has a Node.js backend, so GitHub stores the code but does not run the full app. Use GitHub + Render:

- **GitHub**: private source-code repository.
- **Render**: hosts the public website and runs the Node.js backend.
- **Render persistent disk**: keeps customer requests, exams and imported files between restarts/deploys.

## Before uploading to GitHub

1. Download and extract the CBE Exam Studio ZIP.
2. Create a **private** repository on GitHub, for example `cbe-exam-studio`.
3. In the repository, choose **Add file → Upload files**.
4. Upload the *contents* of the extracted project folder (not the outer folder itself).
5. Make sure the root contains `render.yaml`, `Dockerfile`, `package.json`, `server/` and `public/`.
6. Do **not** upload `.env`, `storage/db.json`, anything inside `storage/imports/`, API keys, passwords, customer information, or exam source files. The included `.gitignore` excludes the local secrets and data when using Git.
7. Commit the files to the `main` branch.

## Deploy from GitHub to Render

1. Create/sign in to a Render account at https://render.com/.
2. Connect your GitHub account to Render.
3. In Render, choose **New → Blueprint**.
4. Select the `cbe-exam-studio` repository and deploy the Blueprint. Render reads `render.yaml` from the repository root.
5. When prompted, set these environment variables:
   - `ADMIN_EMAIL`: your administrator email.
   - `ADMIN_PASSWORD`: a new, unique password (at least 16 characters recommended). Do not reuse a password shared in chat or used on another site.
   - `WHATSAPP_NUMBER`: your WhatsApp number in international format, digits only (for Kenya, start with `254`, without `+`).
   - `JWT_SECRET` is generated automatically by the Blueprint.
6. The Blueprint uses a paid **Starter** web service and attaches a **1 GB persistent disk** at `/app/storage`. This is intentional: the app saves the request/exam database and uploaded imports in that folder.
7. Wait for the deployment to finish. Open the `onrender.com` URL shown on the Render service page. That is your public website; customers do not need localhost or your computer to be on.
8. Open the Admin area and sign in with the email and new password you set in Render.

## Optional AI question generation

The basic generator can be tested without an AI API key. To enable AI-generated drafts, open the Render service → **Environment** → add `OPENAI_API_KEY` with your own API key → save and redeploy. Never put this key in frontend JavaScript or GitHub.

## Ongoing updates

After the repository is connected, pushes to the connected branch trigger automatic deployments. Edit the source, commit/push it to GitHub, and Render deploys the update. See Render's [Node/Express deployment guide](https://render.com/docs/deploy-node-express-app).

## Costs and data safety

- Render Free web services spin down when idle and have an ephemeral filesystem. They cannot use persistent disks, so this JSON-file-backed app would lose customer/exam data on restarts, redeploys or spin-down. Use Free only for a throwaway demo, not real orders.
- The included production Blueprint uses a paid service and persistent disk. Check Render's current [pricing](https://render.com/pricing) before deploying; compute and disk are billed separately.
- Back up important examination and customer data regularly. A persistent disk is not a substitute for backups.

## Important security notes

- Keep the GitHub repository private while setting up the business.
- Never commit `.env`, `storage/db.json`, imported documents, API keys or passwords.
- If a real password was ever pasted into a chat, screenshot, source file or public repository, change it before launch.
- Do not store payment card details. This app uses manual WhatsApp payment confirmation; it does not process card or M-Pesa payments automatically.
