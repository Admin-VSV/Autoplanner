# Study Planner Teammate Handoff

## What This Product Is

Study Planner is a student app designed to help middle school and high school students avoid missing important assignments.

The core idea is simple:

> Connect Canvas, understand what work matters most, and tell the student the top 3 important things to do today.

This is not supposed to be a giant school operating system in version 1.

Version 1 is focused on one main promise:

> Never miss important assignments again.

## The User Problem

The target user is a student who:

- uses Canvas
- sometimes knows about assignments but forgets them
- gets overwhelmed by schoolwork
- procrastinates
- does not always know what to work on first

The main pain point is not "I cannot access my assignments."

The real pain point is:

> "I forgot something important until the last minute, and then I had to panic."

## What The App Should Do In V1

The app should:

- connect to Canvas
- pull courses, assignments, due dates, and submission status
- figure out which assignments are most important
- show the student the top 3 things to do today
- send reminders for important work
- let the student mark work done or already submitted

## What Counts As "Important"

An assignment is important if it is:

- due soon
- or likely to materially affect the student's grade

The app should not treat every assignment as equally important.

## Daily Top 3 Logic

The app should not just sort by due date.

The ideal top 3 should include:

1. One quick win for momentum
2. One high-impact assignment for grade improvement
3. One urgent assignment with a close deadline

There should also be a guardrail so one class does not get ignored too long.

## Day-One Experience

After the student signs up and connects Canvas, the app should quickly show:

- their classes
- important assignments
- the top 3 tasks for today

The first recommendation should ideally be:

> a short task that is easy to finish but still helps their grade

This helps the student feel momentum instead of stress.

## Trust Rules

This app has to be trustworthy.

If the app tells a student to do work they already submitted, they will stop trusting it.

So V1 needs:

- automatic Canvas sync
- manual student override

The most important manual override is:

> "This was already submitted."

## What We Are Not Building Yet

Do not treat these as required for V1:

- full email reading
- full syllabus intelligence
- advanced AI difficulty scoring
- parent portal
- school admin tools
- every possible LMS

These may come later, but they should not block the first version.

## Product Summary In One Sentence

Study Planner is a Canvas companion app that tells students the top 3 important things to do today so they never miss important assignments again.

## Team Roles

### Role 1: Mobile / Frontend

You are responsible for the student app experience.

Your area includes:

- onboarding screens
- Canvas connection flow
- dashboard
- task cards
- reminders UI
- settings

You should optimize for:

- clear, simple UX
- low stress
- quick readability
- obvious actions like "mark done" and "already submitted"

### Role 2: Backend / Integrations

You are responsible for data and syncing.

Your area includes:

- Supabase setup
- database schema
- auth
- Canvas integration
- assignment sync jobs
- storing courses, assignments, and submissions

You should optimize for:

- reliable sync
- clean data model
- secure per-user data separation
- simple APIs for the frontend

### Role 3: Recommendation Logic / QA / Product

You are responsible for deciding what matters and making the product feel useful.

Your area includes:

- scoring logic for important assignments
- top 3 recommendation logic
- reminder rules
- wording and explanation copy
- testing whether recommendations feel correct

You should optimize for:

- trust
- clear explanations
- avoiding notification spam
- making the app feel genuinely helpful

## Shared Tech Direction

Current recommended stack:

- React Native with Expo
- Supabase
- Canvas API
- GitHub for code and task tracking

## First Shared User Flow

1. Student downloads the app
2. Student signs in
3. Student connects Canvas
4. App syncs courses and assignments
5. App calculates the top 3 important tasks
6. Student sees what to do today
7. Student marks one item done or already submitted

## How To Use This Document With Codex

Each teammate can upload this document to Codex and say something like:

- "Help me build the frontend for this product"
- "Help me design the Supabase schema and Canvas sync for this product"
- "Help me create the recommendation logic and QA plan for this product"

Codex should use this document as the source of truth for what the product is and what V1 includes.

## Important Constraint

If there is a tradeoff, choose the thing that improves this core promise:

> Never miss important assignments again.

If a feature does not clearly support that promise, it probably should not be in V1.
