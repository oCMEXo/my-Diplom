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
const ATTEMPTS = 6;
const WAIT_MS = 10_000;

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
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function withRetry(args) {
  for (let attempt = 1; ; attempt++) {
    if (gcloud(args, { allowFailure: attempt < ATTEMPTS }) !== null) return;
    console.log(`  not ready yet, trying again in ${WAIT_MS / 1000} s (${attempt}/${ATTEMPTS})`);
    sleep(WAIT_MS);
  }
}

const project = gcloud("config get-value project");
if (!project) throw new Error("No project: run `gcloud config set project <project-id>` first.");
const bucket = `${project}-collab-backups`;
const account = `${ACCOUNT_ID}@${project}.iam.gserviceaccount.com`;
const member = `serviceAccount:${account}`;

gcloud("services enable secretmanager.googleapis.com storage.googleapis.com iam.googleapis.com");

if (exists("compute firewall-rules describe default-allow-rdp")) {
  gcloud("compute firewall-rules delete default-allow-rdp");
}

if (!exists(`iam service-accounts describe ${account}`)) {
  gcloud(`iam service-accounts create ${ACCOUNT_ID} --display-name="Collab VM (backups and secrets only)"`);
}

if (!exists(`storage buckets describe gs://${bucket}`)) {
  gcloud(`storage buckets create gs://${bucket} --location=${REGION} --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0`);
}
const tmp = mkdtempSync(path.join(os.tmpdir(), "collab-lifecycle-"));
const lifecycle = path.join(tmp, "lifecycle.json");
writeFileSync(lifecycle, JSON.stringify({ rule: [{ action: { type: "Delete" }, condition: { age: BACKUP_DAYS } }] }));
gcloud(`storage buckets update gs://${bucket} --lifecycle-file="${lifecycle}"`);
rmSync(tmp, { recursive: true, force: true });
for (const role of ["roles/storage.objectCreator", "roles/storage.objectViewer"]) {
  withRetry(`storage buckets add-iam-policy-binding gs://${bucket} --member=${member} --role=${role}`);
}

let locked = 0;
for (const name of SECRETS) {
  const secret = `collab-${name}`;
  if (!exists(`secrets describe ${secret}`)) {
    gcloud(`secrets create ${secret} --replication-policy=user-managed --locations=${REGION}`);
  }
  withRetry(`secrets add-iam-policy-binding ${secret} --member=${member} --role=roles/secretmanager.secretAccessor`);
  const hasValue = Boolean(gcloud(`secrets versions list ${secret} --limit=1 --format="value(name)"`, { allowFailure: true }));
  if (hasValue) {
    gcloud(`secrets remove-iam-policy-binding ${secret} --member=${member} --role=roles/secretmanager.secretVersionAdder`, { allowFailure: true });
    locked++;
  } else {
    withRetry(`secrets add-iam-policy-binding ${secret} --member=${member} --role=roles/secretmanager.secretVersionAdder`);
  }
}

const current = gcloud(`compute instances describe ${INSTANCE} --zone ${ZONE} --format="value(serviceAccounts[0].email)"`);
if (current !== account) {
  gcloud(`compute instances stop ${INSTANCE} --zone ${ZONE}`);
  try {
    withRetry(`compute instances set-service-account ${INSTANCE} --zone ${ZONE} --service-account=${account} --scopes=cloud-platform`);
  } finally {
    gcloud(`compute instances start ${INSTANCE} --zone ${ZONE}`);
  }
}

console.log(`\nbucket: gs://${bucket}`);
console.log(`service account: ${account}`);
console.log(`secrets: ${SECRETS.map((name) => `collab-${name}`).join(", ")}`);
if (locked === SECRETS.length) {
  console.log("All secrets have a value, so the VM may now only read them.");
} else {
  console.log("Next: node infra/gcp/deploy.mjs, then run this script once more to take away the VM's right to write secrets.");
}
