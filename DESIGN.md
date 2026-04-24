# StudyPlanner Design Direction

## Brand idea

StudyPlanner should feel calm, trustworthy, and slightly grown-up.
It is not a loud productivity app and it is not a childish school app.
The product promise is simple:

> Never miss important assignments again.

The logo system should support that promise by feeling:

- organized
- reassuring
- student-friendly
- clear at small iOS icon sizes

## Logo concept

The logo uses a single planner sheet with an oversized checkmark.

Why this works:

- the planner sheet signals assignments and structure
- the checkmark signals completion and confidence
- the small coral badge adds urgency without making the brand stressful
- the stacked back sheet hints that the app helps sort through multiple tasks

This is meant to read as:

- "your schoolwork, clarified"
- "one clear next move"

## Color system

Primary brand colors:

- `#21352C` deep pine
- `#FCFAF6` soft paper
- `#9DB8A7` muted sage
- `#DB7D58` warm coral
- `#E5D9C8` sand border

Usage:

- deep pine = trust, structure, shell backgrounds
- soft paper = content, cards, readable surfaces
- muted sage = supportive secondary depth
- warm coral = urgency, focus, completion highlight

## Asset map

Generated brand assets live in:

- [logo-tile.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\brand\logo-tile.png)
- [logo-mark.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\brand\logo-mark.png)
- [logo-tile.svg](C:\Users\gamer\OneDrive\Documents\New%20project\assets\brand\logo-tile.svg)
- [logo-mark.svg](C:\Users\gamer\OneDrive\Documents\New%20project\assets\brand\logo-mark.svg)

App-facing outputs:

- [icon.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\icon.png)
- [adaptive-icon.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\adaptive-icon.png)
- [splash-icon.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\splash-icon.png)
- [favicon.png](C:\Users\gamer\OneDrive\Documents\New%20project\assets\favicon.png)

Regeneration script:

- [generate-logo-assets.ps1](C:\Users\gamer\OneDrive\Documents\New%20project\scripts\generate-logo-assets.ps1)

## Usage guidance

Do:

- use the tile icon when the app needs a recognizable branded object
- use the transparent mark for splash and adaptive contexts
- preserve the warm coral checkmark as the only high-energy accent

Do not:

- recolor the checkmark to random provider colors
- stretch the mark
- put the transparent mark on very light paper without enough contrast
- replace the planner-sheet silhouette with a generic graduation cap or book

## Product tone

The visual system should keep feeling like:

- one calm desk
- one clear plan
- one trustworthy place to check what matters
