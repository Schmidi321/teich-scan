@echo off
rem Baut die iPhone-App als Ad-hoc-Version (Profil preview) in der Expo-Cloud. Jeder Build kostet Expo-Guthaben.
rem Vorher im Teich-Scan-Ordner "npm run app" laufen lassen, damit die App die aktuelle Auswertung enthaelt.
cd /d "%~dp0"
set EAS_NO_VCS=1
set EAS_PROJECT_ROOT=%CD%
call npx eas-cli@latest build --platform ios --profile preview
pause
