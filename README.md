# Folio — AI Invoice & Receipt Workspace

Minimalist, Claude-inspired artifact-driven workspace for ingesting, AI-summarizing, PDF-archiving, and querying WhatsApp & uploaded invoices.

## Architecture Overview

- **Frontend:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Radix/Shadcn UI primitives, Lucide Icons, Recharts.
- **Backend & Auth:** Next.js API Routes + Supabase (PostgreSQL, `pgvector`, Supabase Auth, private Supabase Storage).
- **AI & PDF Pipeline:** Gemini / OpenAI multimodal vision structured JSON extraction + `pdf-lib`, `mammoth`, `xlsx`, `pdf-parse` universal A4 PDF normalization.

## Setup Instructions

1. **Supabase Database & Storage**
   - Create a Supabase project and run [0001_initial_schema.sql](file:///c:/Users/Dhanush%20S/internship/folio/supabase/migrations/0001_initial_schema.sql) in the Supabase SQL Editor.
   - Enable **Google OAuth** under *Authentication -> Providers -> Google* and add `http://localhost:3000/auth/callback` (and your production URL) to *Redirect URLs*.

2. **Environment Variables**
   - Copy `.env.example` to `.env.local` and fill in:
     - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
     - `OWNER_EMAIL` (automatically promotes this verified Gmail account to `role = 'owner'`)
     - `GEMINI_API_KEY` or `OPENAI_API_KEY`
     - Optional: `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`

3. **Run Locally**
   ```bash
   npm install
   npm run dev
   ```
