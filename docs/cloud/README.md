# Cloud

Collab runs in Google Cloud: https://35-228-155-63.sslip.io (project `project-d64af781-2588-4bb2-a48`,
region `europe-north1`, Finland). This page lists what the Cloud criterion asks for, where it is, and how
to check it.

## Requirements

| Requirement | Where it is | How to check |
|---|---|---|
| Public address | https://35-228-155-63.sslip.io, a static IP, with a free HTTPS certificate that Caddy gets and renews by itself | open the address; `curl https://35-228-155-63.sslip.io/api/health/ready` answers `{"status":"ok","database":"ok","redis":"ok"}` |
| Step-by-step deployment | [Deploy from scratch](#deploy-from-scratch) below; details in [docs/deploy-gcp.md](../deploy-gcp.md) | the commands are the ones used for the live site; each is one line and works in PowerShell and bash |
| Cloud architecture and all resources | [Architecture](#architecture) and [Resources](#resources) below | `gcloud compute instances list`, `gcloud storage buckets list`, `gcloud secrets list` |
| At least one managed service | **Cloud Storage**: daily database backups go to a bucket that deletes them after 30 days. **Secret Manager**: the database password, JWT keys and the run access code | `gcloud storage ls gs://project-d64af781-2588-4bb2-a48-collab-backups/backups/`; `gcloud secrets list` |
| Secrets outside the code | The secrets are in Secret Manager. On each deploy the VM reads them and writes `/opt/collab/.env` (readable only by root), which Docker Compose passes to the services as environment variables. The repository has only `.env.example` files with placeholders. | `git grep -n "JWT_ACCESS_SECRET="` shows only examples; [remote-deploy.sh](../../infra/gcp/remote-deploy.sh) |
| Network and firewall | Only 80 and 443 are open for the site, plus SSH for deploys. PostgreSQL, Redis and the internal services have no public ports: they talk inside the Docker network. See [Network](#network). | `gcloud compute firewall-rules list`; `nc -vz 35.228.155.63 5432` fails |
| Least privilege | The VM runs as its own service account `collab-vm` instead of the shared default compute account. It may only add and read objects in one bucket (it cannot delete backups) and read four secrets. It can add secret versions only until the first deploy has stored them. | `gcloud compute instances describe collab --zone europe-north1-a --format="value(serviceAccounts[0].email)"` |
| No paid leftovers | [After the check](#after-the-check) lists the commands that delete everything | `gcloud compute instances list` and the other lists are empty afterwards |

## Architecture

```mermaid
flowchart LR
  User([Browser]) -- "HTTPS 443" --> Caddy
  subgraph GCP["Google Cloud project, europe-north1"]
    subgraph VM["Compute Engine VM collab (e2-medium, Debian 12)"]
      Caddy["Caddy\nHTTPS, static site, proxy"]
      API["api\nFastify REST"]
      Collab["collab\nHocuspocus WebSocket"]
      Runner["runner\ncode sandbox"]
      PG[("PostgreSQL 16")]
      Redis[("Redis 7")]
      Backup["backup\npg_dump daily"]
      Upload["backup-upload\ngcloud storage rsync"]
      Caddy --> API & Collab & Runner
      API --> PG & Redis
      Collab --> PG & Redis
      Runner --> Redis
      Backup --> PG
      Backup -. dumps .-> Upload
    end
    Bucket[("Cloud Storage\ncollab-backups\ndelete after 30 days")]
    Secrets[["Secret Manager\n4 secrets"]]
    IP{{"Static IP collab-ip"}}
    FW{{"Firewall: 80, 443, 22"}}
  end
  Upload -- "service account collab-vm" --> Bucket
  VM -- "read on deploy" --> Secrets
  IP --- VM
  FW --- VM
```

All parts of the app run on one VM in Docker Compose ([infra/gcp/docker-compose.yml](../../infra/gcp/docker-compose.yml)).
Caddy is the only container with public ports. Backups and secrets live in managed services outside
the VM, so losing the VM's disk does not lose the backups.

## Resources

| Resource | Name | Settings | Cost |
|---|---|---|---|
| Compute Engine VM | `collab` | e2-medium (2 vCPU, 4 GB), Debian 12, zone `europe-north1-a` | about $27/month |
| Persistent disk | `collab` | 30 GB pd-balanced, boot disk of the VM | about $3/month |
| Static external IP | `collab-ip` | 35.228.155.63, region `europe-north1` | about $3/month |
| Firewall rule | `collab-web` | in: TCP 80, 443, UDP 443 from anywhere, to VMs tagged `collab-web` | free |
| Cloud Storage bucket | `project-d64af781-2588-4bb2-a48-collab-backups` | region `europe-north1`, uniform access, public access blocked, objects deleted after 30 days | cents |
| Secret Manager secrets | `collab-jwt-access-secret`, `collab-jwt-refresh-secret`, `collab-postgres-password`, `collab-run-access-code` | stored in `europe-north1` | cents |
| Service account | `collab-vm` | roles only on the bucket and on the four secrets | free |

The whole setup costs about $34 a month and is paid from the free trial credit.

## Network

| Rule | Ports | From | Why |
|---|---|---|---|
| `collab-web` | TCP 80, TCP 443, UDP 443 | anywhere | the site: HTTP redirects to HTTPS, HTTP/3 on UDP 443 |
| `default-allow-ssh` | TCP 22 | anywhere | `gcloud compute ssh` for deploys; only key login, keys are managed by Google |
| `default-allow-icmp` | ICMP | anywhere | ping |
| `default-allow-internal` | all | 10.128.0.0/9 | traffic inside the project network |

The default rule that opened RDP (3389) to everyone was deleted: the VM is Linux and does not use it.
PostgreSQL (5432), Redis (6379) and the app ports (3001, 1234, 3003) are not published by Docker, so they
cannot be reached from outside even if a firewall rule allowed it.

## Deploy from scratch

You need the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install), Node.js 20+, pnpm and git.
Every command below is one line, so it works the same in PowerShell, Git Bash and Linux shells.

1. Project and billing:

   ```bash
   gcloud auth login
   gcloud projects create <project-id> --name="Collab diploma"
   gcloud billing projects link <project-id> --billing-account=<billing-account-id>
   gcloud config set project <project-id>
   gcloud config set compute/zone europe-north1-a
   gcloud services enable compute.googleapis.com
   ```

2. Address, firewall and the VM:

   ```bash
   gcloud compute addresses create collab-ip --region=europe-north1
   gcloud compute firewall-rules create collab-web --allow=tcp:80,tcp:443,udp:443 --target-tags=collab-web
   gcloud compute instances create collab --zone=europe-north1-a --machine-type=e2-medium --image-family=debian-12 --image-project=debian-cloud --boot-disk-size=30GB --boot-disk-type=pd-balanced --address=collab-ip --tags=collab-web --metadata-from-file=startup-script=infra/gcp/vm-setup.sh
   ```

   `vm-setup.sh` installs Docker and adds swap.

3. Managed services and the service account:

   ```bash
   node infra/gcp/cloud-setup.mjs
   ```

   [cloud-setup.mjs](../../infra/gcp/cloud-setup.mjs) enables Secret Manager, deletes the open RDP rule,
   creates the bucket (30-day rule, no copies of deleted objects), the four secrets and the `collab-vm`
   service account with access only to them, and moves the VM to that account. The VM restarts once;
   the script starts it again even if a step fails. If it ever stops halfway, run
   `gcloud compute instances start collab --zone=europe-north1-a` and run the script again: it skips
   what is already in place.

4. The app:

   ```bash
   pnpm install
   node infra/gcp/deploy.mjs
   ```

   [deploy.mjs](../../infra/gcp/deploy.mjs) builds the web app, sends the committed code to the VM and runs
   [remote-deploy.sh](../../infra/gcp/remote-deploy.sh) there. On the first run that script makes new
   random secrets (or takes the ones already in `/opt/collab/.env`) and stores them in Secret Manager;
   later runs read them back. Then it builds the images, runs the database migrations and starts
   everything. If Secret Manager cannot be read, the deploy stops before anything is replaced.

5. Run step 3 once more. Now that every secret has a value, the script takes away the VM's right to add
   new secret versions, so the VM can only read them.

6. Check: open `https://<ip-with-dashes>.sslip.io`; `/api/health/ready` must answer `ok`. The first backup
   reaches the bucket within an hour; `sudo docker compose -f infra/gcp/docker-compose.yml logs backup-upload`
   on the VM shows the upload.

Updates are only `node infra/gcp/deploy.mjs`.

**Before the first deploy of new code to a site that already has data,** make a dump by hand, because
the deploy runs the new database migrations:

```bash
gcloud compute ssh collab --zone=europe-north1-a --command "sudo sh -c 'cd /opt/collab/src && docker compose -f infra/gcp/docker-compose.yml exec -T postgres pg_dump -U collab -Fc collab > /root/before-deploy.dump && ls -lh /root/before-deploy.dump'"
```

## Secrets: what to keep in mind

- Secret Manager is the source of truth. A JWT key or the access code changed by hand in
  `/opt/collab/.env` is replaced from Secret Manager on the next deploy. Other settings in `.env` (mail,
  GitHub sign-in, limits) stay.
- Do not change `collab-postgres-password` in Secret Manager: PostgreSQL keeps the password it was
  created with, and the app would no longer log in.
- Values are hex strings; the deploy script writes them into `.env` as they are.

## After the check

Stop paying for everything with these commands (or delete the whole project with
`gcloud projects delete <project-id>`):

```bash
gcloud compute instances delete collab --zone=europe-north1-a
gcloud compute addresses delete collab-ip --region=europe-north1
gcloud compute firewall-rules delete collab-web
gcloud storage rm --recursive gs://<project-id>-collab-backups
gcloud secrets delete collab-jwt-access-secret
gcloud secrets delete collab-jwt-refresh-secret
gcloud secrets delete collab-postgres-password
gcloud secrets delete collab-run-access-code
gcloud iam service-accounts delete collab-vm@<project-id>.iam.gserviceaccount.com
```

Deleting the VM also deletes its disk. Afterwards `gcloud compute instances list`,
`gcloud compute disks list` and `gcloud compute addresses list` are empty, and nothing is billed.
