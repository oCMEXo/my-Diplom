# Deployment on Google Cloud

The whole site runs on one Compute Engine virtual machine: PostgreSQL, Redis, api, collab, runner and
Caddy in Docker Compose (`infra/gcp/docker-compose.yml`). Caddy serves the built site and, on the same
address, proxies `/api`, `/collab` and `/terminal`, like the local test hosting, and gets the HTTPS
certificate by itself. No own domain is needed: an address like `https://35-228-1-2.sslip.io` is built
from the IP.

Running code and the terminal on the public site need the owner's access code (`RUN_ACCESS_CODE`).

Caddy sends messenger bots to the preview page in the API (`/preview/*`), so an invite link in a chat
shows the title "Name invites you to the project…" and a picture.

Deployed on 5 November 2026: **https://35-228-155-63.sslip.io**, project
`project-d64af781-2588-4bb2-a48`.

## What gets created

| Resource | Settings |
|---|---|
| VM `collab` | e2-medium (2 vCPU, 4 GB), Debian 12, 30 GB pd-balanced disk, zone `europe-north1-a` (Finland, EU) |
| Static IP `collab-ip` | so the site address does not change after a restart |
| Firewall rule `collab-web` | incoming TCP 80, 443 and UDP 443 for machines tagged `collab-web` |
| Bucket `<project-id>-collab-backups` | Cloud Storage, database backups, deleted after 30 days |
| Secrets `collab-*` | Secret Manager: database password, two JWT keys, the run access code |
| Service account `collab-vm` | the VM's identity; may only use the bucket and the four secrets |

All resources, the firewall and the architecture are in [docs/cloud](cloud/README.md).

## Once: project and machine

```bash
gcloud auth login
gcloud projects create <project-id> --name="Collab diploma"
gcloud billing projects link <project-id> --billing-account=<billing-account-id>
gcloud config set project <project-id>
gcloud services enable compute.googleapis.com
gcloud compute addresses create collab-ip --region=europe-north1
gcloud compute firewall-rules create collab-web --allow=tcp:80,tcp:443,udp:443 --target-tags=collab-web
gcloud compute instances create collab --zone=europe-north1-a --machine-type=e2-medium --image-family=debian-12 --image-project=debian-cloud --boot-disk-size=30GB --boot-disk-type=pd-balanced --address=collab-ip --tags=collab-web --metadata-from-file=startup-script=infra/gcp/vm-setup.sh
```

`infra/gcp/vm-setup.sh` installs Docker, adds 2 GB of swap and pulls the sandbox images.

Then the managed services:

```bash
node infra/gcp/cloud-setup.mjs
```

It creates the backup bucket, the secrets and the `collab-vm` service account, moves the VM to that
account (the VM restarts once) and deletes the default rule that opens RDP. It is safe to run again. Run it
once more after the first deploy: then it takes away the VM's right to write secrets.

## Every update

```bash
node infra/gcp/deploy.mjs
```

On Windows, run it from PowerShell or cmd: in Git Bash `gcloud compute ssh` cannot find its key (the
script works around it, but manual `gcloud compute ssh` commands from Git Bash fail with "The system
cannot find the path specified").

The script builds the site on this computer, packs the committed code (`git archive HEAD`), copies both
archives to the machine and runs `infra/gcp/remote-deploy.sh` there: building the images, migrations,
restart. The secrets come from Secret Manager; on the first run the script makes random ones and stores
them there. They are written to `/opt/collab/.env` (readable only by root) and reach the services as
environment variables. The script saves the access code in `infra/gcp/.state/run-access-code.txt` (outside
git).

## Maintenance

```bash
gcloud compute ssh collab --zone=europe-north1-a
cd /opt/collab/src && sudo docker compose -f infra/gcp/docker-compose.yml logs -f api
```

To stop the machine and save credit (the address stays; the disk and IP are still billed):

```bash
gcloud compute instances stop collab --zone=europe-north1-a
```

## Settings for running it as a service

Add these to `/opt/collab/.env` on the VM (then `node infra/gcp/deploy.mjs` copies them into place):

| Setting | What it does |
|---|---|
| `SMTP_URL`, `MAIL_FROM` | Email for confirming addresses and resetting passwords, for example `smtp://user:password@smtp.example.com:587` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | "Continue with GitHub". The OAuth app's callback is `https://<site>/api/auth/github/callback` |
| `MAX_PROJECTS_PER_USER`, `MAX_FILES_PER_PROJECT`, `RUNS_PER_MINUTE` | Limits per person (defaults 100, 2000 and 20) |

## Stronger sandbox (gVisor)

```bash
gcloud compute ssh collab --zone=europe-north1-a --command "sudo bash /opt/collab/src/infra/gcp/enable-gvisor.sh"
```

The script installs gVisor, checks that a container starts with it, sets `SANDBOX_RUNTIME=runsc` and
restarts the runner. Every program and terminal then runs on gVisor's kernel in user space instead of the
host kernel.

## Backups

The `backup` service dumps the database when it starts and then once a day into the `backups` volume
(files like `collab-2026-12-03T030000Z.dump`) and keeps 7 days. To make one now, or to restore one:

```bash
cd /opt/collab/src
sudo docker compose -f infra/gcp/docker-compose.yml run --rm -e BACKUP_ONCE=1 backup
sudo docker compose -f infra/gcp/docker-compose.yml exec backup ls -l /backups
sudo docker compose -f infra/gcp/docker-compose.yml exec backup pg_restore --clean --if-exists --no-owner -d collab /backups/collab-2026-12-03T030000Z.dump
```

The `backup-upload` service copies new dumps to the Cloud Storage bucket every hour, and the bucket keeps
them 30 days, so the backups survive even if the VM's disk is lost. The VM may add and read files in the
bucket but not delete them. To restore from the bucket, on the VM:

```bash
gcloud storage ls gs://<project-id>-collab-backups/backups/
gcloud storage cp gs://<project-id>-collab-backups/backups/collab-2026-12-03T030000Z.dump /tmp/
cd /opt/collab/src
sudo docker compose -f infra/gcp/docker-compose.yml cp /tmp/collab-2026-12-03T030000Z.dump backup:/backups/
sudo docker compose -f infra/gcp/docker-compose.yml exec backup pg_restore --clean --if-exists --no-owner -d collab /backups/collab-2026-12-03T030000Z.dump
```

## Watching the site

- `https://<site>/api/health/ready` answers 200 only when the database and Redis work. Point a free uptime
  monitor at it.
- Errors from browsers are written to the API log as `client error`:
  `sudo docker compose -f infra/gcp/docker-compose.yml logs api | grep "client error"`.
- Usage numbers for the last 7 days:
  `sudo docker compose -f infra/gcp/docker-compose.yml exec api pnpm --filter @collab/api stats`.
