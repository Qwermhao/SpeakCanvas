#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
project="${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
region="${REGION:-asia-southeast1}"
service="${SERVICE_NAME:-speakcanvas}"
bucket="${SPEAKCANVAS_SNAPSHOT_BUCKET:-${project}-speakcanvas-boards}"
: "${project:?Set GOOGLE_CLOUD_PROJECT to the target project.}"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com storage.googleapis.com aiplatform.googleapis.com speech.googleapis.com --project="$project"
if ! gcloud storage buckets describe "gs://$bucket" --project="$project" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$bucket" --project="$project" --location="$region" --uniform-bucket-level-access --public-access-prevention
fi
model="${GEMINI_MODEL:-gemini-4-hydrogen}"
envs="SPEAKCANVAS_SNAPSHOT_BUCKET=$bucket,GOOGLE_CLOUD_PROJECT=$project,GOOGLE_CLOUD_LOCATION=${GOOGLE_CLOUD_LOCATION:-global},GEMINI_MODEL=$model,GEMINI_AUDIO_MODEL=${GEMINI_AUDIO_MODEL:-$model},GEMINI_LIVE_MODEL=${GEMINI_LIVE_MODEL:-gemini-4-live}"
opts=()
if [[ -n "${GEMINI_KEY_SECRET:-}" ]]; then
  opts+=(--update-secrets "GEMINI_API_KEY=${GEMINI_KEY_SECRET}:latest")
  envs+=",GOOGLE_GENAI_USE_VERTEXAI=false"
else
  envs+=",GOOGLE_GENAI_USE_VERTEXAI=true"
fi
if [[ -n "${RUNTIME_SERVICE_ACCOUNT:-}" ]]; then
  opts+=(--service-account "$RUNTIME_SERVICE_ACCOUNT")
fi
gcloud run deploy "$service" --project="$project" --source=. --region="$region" \
  --allow-unauthenticated --cpu=2 --memory=2Gi --concurrency=4 --min-instances=0 --max-instances=3 \
  --timeout=300 --update-env-vars="$envs" "${opts[@]}" --quiet
