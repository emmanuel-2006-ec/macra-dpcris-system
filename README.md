# DPCRIS — Digital Postal and Courier Regulatory Information System (MACRA)

Live Demo: https://macra-dpcris-system.onrender.com

## Overview
DPCRIS is an integrated 5-layer web platform built for MACRA, postal/courier operators, field capture agents, and consumers.

- **Layer 1 — Capture:** Offline-first web capture app with localStorage queue, GPS, and idempotent sync.
- **Layer 2 — Engine:** Node.js + Express + SQLite multi-tenant regulatory engine (licensing, tariffs, complaints, risk, audit).
- **Layer 3 — Bridge:** REST API integration mocks for Operator Format A, Format B (`mass_grams/1000`, `EXP→Express`), Payment Gateway, and MRA Tax.
- **Layer 4 — Connect:** Public parcel tracking, licensed directory, consumer complaint portal, satisfaction ratings, USSD/SMS simulator (`*384*DPCRIS#`), and AI parcel chatbot.
- **Layer 5 — Response:** MACRA BI dashboard, automated Rules & T01–T17 verifier, CSV exports, and print/PDF reports.

## Demo Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| MACRA Admin | `macra@macra.mw` | `macra123` |
| Courier Company | `operator@test.mw` | `operator123` |
| Field Agent | `agent@test.mw` | `agent123` |
| Consumer | `consumer@test.mw` | `consumer123` |

## Key URLs
- Landing: `/`
- Login: `/login.html`
- Public Tracking + AI Chat: `/track.html`
- Licensed Couriers Directory: `/directory.html`
- AI Chatbot & USSD Simulator: `/simulator.html`
- Integration Lab (Layer 3 mocks + T16 replay): `/integration-lab.html`
- MACRA Dashboard: `/macra/dashboard.html`
- Company Dashboard: `/company/dashboard.html`
- Consumer Dashboard: `/consumer/dashboard.html`
- Field Agent Offline Capture: `/agent/capture.html`
- Health Check: `/api/health`

## Data Pack
`DPCRIS DUMMY DATA.xlsx` (41 sheets) is automatically imported into `dpcris.sqlite` on first boot.

## Local Setup
```bash
npm install
npm run init-db
npm start
