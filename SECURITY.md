# Security policy

Do not publish `.env`, database files, customer data, uploaded examination files, API keys, access tokens or real administrator credentials.

The `.gitignore` excludes `.env`, the local JSON database and imported files. Check this before every GitHub push. If a secret is accidentally pushed, revoke or rotate it immediately; deleting it in a later commit does not remove it from Git history.

This is a lightweight MVP, not a security-audited commercial service. Review authentication, data storage, backups and privacy obligations before accepting real customer information or payments.

## Optional website reader

The optional reader fetches public static HTML and same-site public text PDFs only. It uses HTTPS, rejects local/private destinations, applies host restrictions, checks `robots.txt`, and stops on login, payment or CAPTCHA screens. It does not execute JavaScript or circumvent access controls. Only scan sources you are authorized to access and process; permission to access content does not automatically grant redistribution rights.
