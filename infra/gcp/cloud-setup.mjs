import { execSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ZONE = process.env.GCP_ZONE ?? "europe-north1-a";
const REGION = ZONE.replace(/-[a-z]$/, "");
const INSTANCE = process.env.GCP_INSTANCE ?? "collab";
const ACCOUNT_ID = "collab-vm";
const SECRETS = ["jwt-access-secret", "jwt-refresh-secret", "postgres-password", "run-access-code"];
const BACKUP_DAYS = 30;

const home = process.platform === "win32" ? { HOME: os.homedir() } : {};
function gcloud(args, { allowFailure = false } = {}) {
  console.log(`$ gcloud ${args}`);
  try {
    return execSync(`gcloud ${args} --quiet`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", allowFailure ? "ignore" : "inherit"],
      env: { ...process.env, ...home },
    }).trim();
  } catch (error) {
    if (allowFailure) return null;
    throw error;
  }
}
const exists = (args) => gcloud(args, { allowFailure: true }) !== null;

const project = gcloud("config get-value project");
const bucket = `${project}-collab-backups`;
const account = `${ACCOUNT_ID}@${project}.iam.gserviceaccount.com`;
const member = `serviceAccount:${account}`;

gcloud("services enable secretmanager.googleapis.com storage.googleapis.com iam.googleapis.com");

if (!exists(`iam service-accounts describe ${account}`)) {
  gcloud(`iam service-accounts create ${ACCOUNT_ID} --display-name="Collab VM (backups and secrets only)"`);
}

if (!exists(`storage buckets describe gs://${bucket}`)) {
  gcloud(`storage buckets create gs://${bucket} --location=${REGION} --uniform-bucket-level-access --public-access-prevention`);
}
const tmp = mkdtempSync(path.join(os.tmpdir(), "collab-lifecycle-"));
const lifecycle = path.join(tmp, "lifecycle.json");
writeFileSync(lifecycle, JSON.stringify({ rule: [{ action: { type: "Delete" }, condition: { age: BACKUP_DAYS } }] }));
gcloud(`storage buckets update gs://${bucket} --lifecycle-file="${lifecycle}"`);
rmSync(tmp, { recursive: true, force: true });
for (const role of ["roles/storage.objectCreator", "roles/storage.objectViewer"]) {
  gcloud(`storage buckets add-iam-policy-binding gs://${bucket} --member=${member} --role=${role}`);
}

for (const name of SECRETS) {
  const secret = `collab-${name}`;
  if (!exists(`secrets describe ${secret}`)) {
    gcloud(`secrets create ${secret} --replication-policy=user-managed --locations=${REGION}`);
  }
  for (const role of ["roles/secretmanager.secretAccessor", "roles/secretmanager.secretVersionAdder"]) {
    gcloud(`secrets add-iam-policy-binding ${secret} --member=${member} --role=${role}`);
  }
}

const current = gcloud(`compute instances describe ${INSTANCE} --zone ${ZONE} --format="value(serviceAccounts[0].email)"`);
if (current !== account) {
  gcloud(`compute instances stop ${INSTANCE} --zone ${ZONE}`);
  gcloud(`compute instances set-service-account ${INSTANCE} --zone ${ZONE} --service-account=${account} --scopes=cloud-platform`);
  gcloud(`compute instances start ${INSTANCE} --zone ${ZONE}`);
}

if (exists("compute firewall-rules describe default-allow-rdp")) {
  gcloud("compute firewall-rules delete default-allow-rdp");
}

console.log(`\nbucket: gs://${bucket}`);
console.log(`service account: ${account}`);
console.log(`secrets: ${SECRETS.map((name) => `collab-${name}`).join(", ")}`);
console.log("Next: node infra/gcp/deploy.mjs");
