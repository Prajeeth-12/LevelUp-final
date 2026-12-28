# LevelUP — AWS Deployment & Account Recreation Runbook

Use this guide to inspect all live endpoints/DNS records or recreate the entire **LevelUP** stack on a new AWS account from scratch.

---

## 1. Live URLs, Domains & CNAMEs

| Purpose | Value | Where Configured |
|---|---|---|
| **Production App** | `https://levelup.prajeeth.tech` | CloudFront Alias + Namify DNS |
| **DNS CNAME (`levelup`)** | `levelup.prajeeth.tech` → `dp0bbsqx168cn.cloudfront.net` | Namify DNS Manager *(update target to new CloudFront domain on recreation)* |
| **ACM SSL Certificate** | `levelup.prajeeth.tech` *(must be created in **`us-east-1`**)* | AWS Certificate Manager (`us-east-1`) + DNS CNAME validation in Namify |
| **MCP Server URL** | `https://levelup.prajeeth.tech/mcp` | Gemini Custom Connected App |
| **OAuth Discovery** | `https://levelup.prajeeth.tech/.well-known/oauth-authorization-server` | FastAPI MCP router via CloudFront |
| **Firebase Auth Handler** | `https://levelup.prajeeth.tech/__/auth/handler` | Google Cloud Console → OAuth 2.0 Authorized Redirect URIs |
| **GitHub Repository** | `https://github.com/Prajeeth-12/LevelUp-final` | Branch: `feat/modular-dbms-saas` (merge to `main` when ready) |

### Current AWS Account Reference (`582433957876` — `ap-south-1` / `--profile levelup-new`)
- **Free Tier Note:** `FREE` plan ACTIVE on `582433957876` with `$100.00 USD` credits until **June 27, 2027** (migrated off `535002892953`, whose EC2 is stopped and RDS deleted with snapshot `levelup-final-2026-12`).
- **CloudFront (`E6AOTIF6C9BTD`):** `dp0bbsqx168cn.cloudfront.net` (Free Flat-Rate Plan, 5 behaviors max, OAC `E2P57DAU7NU0TU`)
- **EC2 (`i-02e3f969dd266bfaa`):** `t3.micro`, `65.0.45.195` (`ec2-65-0-45-195.ap-south-1.compute.amazonaws.com`), SG `sg-0e27cfa907003d750`, IAM Profile `LevelUpEC2Role`
- **RDS (`levelup-postgres`):** `db.t4g.micro`, PostgreSQL `18.7`, DB `levelup`, `20GB`, private (`PubliclyAccessible: false`), endpoint `levelup-postgres.cp2mwuoqc5ci.ap-south-1.rds.amazonaws.com:5432`
- **S3 Frontend Bucket:** `levelup-web-582433957876-aps1`
- **S3 Vault Bucket:** `levelup-vault-582433957876-aps1`
- **ECR Repository:** `582433957876.dkr.ecr.ap-south-1.amazonaws.com/levelup-backend`

---

## 1b. Where Your API Keys & Config Files Live Locally (and on EC2)

*(All secret files below are `.gitignore`d so they stay on your PC / EC2 and are never pushed to GitHub.)*

| Item | Exact Local / Cloud Location | What's Inside |
|---|---|---|
| **Backend Keys (Groq + Gemini)** | `C:\WORKS\VsCode\LevelUp\backend\.env` | `OPENAI_API_KEY` (Groq), `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENAI_FAST_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY` (Gemini), `FIREBASE_SERVICE_ACCOUNT_PATH` |
| **Firebase Admin Key JSON** | `C:\WORKS\VsCode\LevelUp\backend\firebase-service-account.json` | Firebase Admin service account JSON (same file copied to `/etc/levelup-firebase.json` on EC2) |
| **Frontend Env Files** | `C:\WORKS\VsCode\LevelUp\frontend\.env` & `C:\WORKS\VsCode\LevelUp\frontend\.env.production` | `VITE_API_URL`, `VITE_FIREBASE_AUTH_DOMAIN` (and the 7 `VITE_FIREBASE_*` values also saved in GitHub Variables) |
| **AWS CLI Profiles & Keys** | `C:\Users\praje\.aws\credentials` & `C:\Users\praje\.aws\config` | AWS Access Key ID & Secret Key for `--profile levelup` (plus `default` and `claude-bedrock` config sections) |
| **Production EC2 Env & Key** | EC2 `i-02e3f969dd266bfaa`: `/etc/levelup.env` & `/etc/levelup-firebase.json` | `DATABASE_URL` (RDS endpoint + password), `S3_BUCKET`, `OPENAI_API_KEY`, `EMBEDDING_API_KEY`, Firebase Admin JSON |
| **GitHub CI/CD Config** | `Prajeeth-12/LevelUp-final` → **Settings → Secrets and variables → Actions** | Secret: `AWS_DEPLOY_ROLE_ARN`; Variables: 7 `VITE_FIREBASE_*` values |
| **Web Dashboards (Re-generate Keys)** | Groq: `https://console.groq.com/keys` · Gemini: `https://aistudio.google.com/api-keys` · Firebase Admin JSON: `https://console.firebase.google.com/project/levelup-d7753/settings/serviceaccounts/adminsdk` | Create/rotate keys anytime if moving to a new machine or account |

---

## 2. Step-by-Step Recreation on a New AWS Account (`ap-south-1`)

### Step 1: S3 Buckets (`ap-south-1`)
1. **Frontend SPA bucket:** `levelup-web-<NEW_ACCOUNT_ID>-aps1` (block public access; grant CloudFront OAC read access).
2. **Cloud Vault Blobs bucket:** `levelup-vault-<NEW_ACCOUNT_ID>-aps1` (private; accessed by EC2 role via `boto3`).

### Step 2: RDS PostgreSQL (`ap-south-1`)
1. Create a PostgreSQL **18.x** DB (`db.t4g.micro`, `20 GB`, DB name `levelup`, **Public access: No**).
2. Attach a Security Group allowing inbound TCP **5432** **only** from the EC2 Security Group.
3. Save the generated endpoint + credentials for `DATABASE_URL` in Step 3.

### Step 3: EC2 Backend Host (`ap-south-1`)
1. Launch **`t2.micro`** (Amazon Linux 2023) in the same VPC as RDS.
2. Attach IAM Instance Profile **`LevelUpEC2Role`** with:
   - `AmazonSSMManagedInstanceCore` *(enables keyless GitHub Actions deploys via SSM — no SSH port 22 needed)*
   - `AmazonEC2ContainerRegistryReadOnly` *(for `docker pull` from ECR)*
   - S3 read/write/delete on `levelup-vault-<NEW_ACCOUNT_ID>-aps1/*`
3. Security Group: allow inbound TCP **8000** (for CloudFront origin requests). No SSH port 22 required.
4. Install Docker & enable daemon via SSM/User Data:
   ```bash
   sudo dnf install -y docker && sudo systemctl enable --now docker
   ```
5. Create `/etc/levelup.env` (never commit real secrets to Git):
   ```env
   PROJECT_NAME=LevelUP
   ENV=production
   PUBLIC_BASE_URL=https://levelup.prajeeth.tech
   DATABASE_URL=postgresql+psycopg2://<DB_USER>:<DB_PASS>@<RDS_ENDPOINT>:5432/levelup
   VAULT_STORAGE_BACKEND=s3
   S3_BUCKET=levelup-vault-<NEW_ACCOUNT_ID>-aps1
   AWS_REGION=ap-south-1
   ALLOWED_ORIGINS_RAW=https://levelup.prajeeth.tech
   OPENAI_BASE_URL=https://api.groq.com/openai/v1
   OPENAI_MODEL=openai/gpt-oss-120b
   OPENAI_API_KEY=<GROQ_KEY>
   EMBEDDING_MODEL=gemini-embedding-001
   EMBEDDING_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
   EMBEDDING_API_KEY=<GEMINI_API_KEY>
   ```
6. Copy `firebase-service-account.json` to `/etc/levelup-firebase.json`.

### Step 4: ECR Repository (`ap-south-1`)
```bash
aws ecr create-repository --repository-name levelup-backend --region ap-south-1
```

### Step 5: CloudFront Distribution (Free Flat-Rate Plan — 5 Behaviors Max)
1. In **ACM (`us-east-1`)**, request a public certificate for `levelup.prajeeth.tech` and add its DNS validation CNAME in Namify.
2. Create a CloudFront distribution with:
   - **Alternate domain name (CNAME):** `levelup.prajeeth.tech` + the `us-east-1` ACM cert.
   - **3 Origins:**
     1. S3 Frontend bucket (`levelup-web-<NEW_ACCOUNT_ID>-aps1`)
     2. EC2 public DNS (`ec2-<IP>.ap-south-1.compute.amazonaws.com`, **HTTP only**, port **`8000`**)
     3. Firebase Auth proxy (`levelup-d7753.firebaseapp.com`, **HTTPS only**, port `443`)
   - **5 Cache Behaviors total** (1 Default + 4 Path rules — stays on `$0` Free Plan):
     - `Default (*)` → S3 Frontend (plus Custom Error Responses: `403` & `404` → `/index.html` with HTTP `200` for React Router SPA routes)
     - `/api/*` → EC2 Origin (`CachingDisabled`, `AllViewer` origin request policy, all HTTP methods)
     - `/.well-known/*` → EC2 Origin (`CachingDisabled`, `AllViewerExceptHostHeader` or `AllViewer`)
     - `/mcp*` → EC2 Origin (`CachingDisabled`, `AllViewer`, all HTTP methods)
     - `/__/auth/*` → `levelup-d7753.firebaseapp.com` (`CachingDisabled`, `AllViewerExceptHostHeader`)
3. Update Namify DNS CNAME **`levelup`** → `<NEW_CLOUDFRONT_DOMAIN>.cloudfront.net`.

### Step 6: GitHub Actions OIDC & Pipeline (`Prajeeth-12/LevelUp-final`)
1. Create IAM OIDC Provider in the new AWS account:
   - URL: `https://token.actions.githubusercontent.com`
   - Audience: `sts.amazonaws.com`
2. Create IAM Role **`GitHubActionsLevelUpDeploy`** with:
   - **Trust policy** allowing `token.actions.githubusercontent.com:sub` matching:
     - `repo:Prajeeth-12/LevelUp-final:*`
     - *(and if the repo was renamed, GitHub's `@owner_id/@repo_id` `sub` format — verify in CloudTrail if `AssumeRoleWithWebIdentity` ever denies)*
   - **Permissions:** ECR push (`levelup-backend`), S3 sync (`levelup-web-...`), CloudFront `CreateInvalidation`, and `ssm:SendCommand` / `ssm:GetCommandInvocation` on the EC2 instance.
3. In GitHub (`Settings → Secrets and variables → Actions`):
   - **Secret:** `AWS_DEPLOY_ROLE_ARN` = new role ARN
   - **Variables (7):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN=levelup.prajeeth.tech`, `VITE_FIREBASE_PROJECT_ID=levelup-d7753`, `VITE_FIREBASE_STORAGE_BUCKET=levelup-d7753.firebasestorage.app`, `VITE_FIREBASE_MESSAGING_SENDER_ID=867754501121`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`
4. Update the new account's ECR URI, EC2 instance ID, S3 bucket, and CloudFront Distribution ID in `.github/workflows/deploy.yml` and push.

---

## 3. Firebase & Google OAuth (No Changes Needed Unless Domain Changes)
- **Firebase Console (`levelup-d7753`) → Authentication → Settings → Authorized domains:** `levelup.prajeeth.tech`, `localhost`
- **Google Cloud Console → Credentials → OAuth 2.0 Client → Authorized redirect URIs:** `https://levelup.prajeeth.tech/__/auth/handler`

---

## 4. Pause / Teardown Current Account (`535002892953`) Before Dec 31, 2026
To avoid charges starting Jan 1, 2027:
```powershell
# Stop EC2 (keeps disk & /etc/levelup.env)
aws ec2 stop-instances --instance-ids i-05b0947d7141e3c7b --region ap-south-1 --profile levelup

# Snapshot + delete RDS (permanently $0 compute, restore anytime from snapshot)
aws rds delete-db-instance --db-instance-identifier levelup-postgres --final-db-snapshot-identifier levelup-final-2026-12 --region ap-south-1 --profile levelup
```
