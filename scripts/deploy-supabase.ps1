$ErrorActionPreference = 'Stop'

if (-not $env:SUPABASE_PROJECT_REF) {
  throw 'SUPABASE_PROJECT_REF is required.'
}

Write-Host 'Linking Supabase project...'
cmd /c npx supabase link --project-ref $env:SUPABASE_PROJECT_REF

Write-Host 'Pushing database migrations...'
cmd /c npx supabase db push

Write-Host 'Deploying edge functions...'
cmd /c npx supabase functions deploy canvas-oauth-start
cmd /c npx supabase functions deploy canvas-oauth-callback
cmd /c npx supabase functions deploy canvas-token-connect
cmd /c npx supabase functions deploy canvas-sync
cmd /c npx supabase functions deploy scheduled-sync
cmd /c npx supabase functions deploy reminder-dispatch

Write-Host 'Supabase deploy complete.'
