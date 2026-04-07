$ErrorActionPreference = 'Stop'

if (-not $env:SUPABASE_PROJECT_REF) {
  throw 'SUPABASE_PROJECT_REF is required.'
}

Write-Host 'Linking Supabase project...'
cmd /c npx --yes supabase@2.85.0 link --project-ref $env:SUPABASE_PROJECT_REF

Write-Host 'Pushing database migrations...'
cmd /c npx --yes supabase@2.85.0 db push

Write-Host 'Deploying edge functions...'
cmd /c npx --yes supabase@2.85.0 functions deploy canvas-oauth-start
cmd /c npx --yes supabase@2.85.0 functions deploy canvas-oauth-callback
cmd /c npx --yes supabase@2.85.0 functions deploy canvas-sync
cmd /c npx --yes supabase@2.85.0 functions deploy calendar-feed-sync
cmd /c npx --yes supabase@2.85.0 functions deploy scheduled-sync

Write-Host 'Supabase deploy complete.'
