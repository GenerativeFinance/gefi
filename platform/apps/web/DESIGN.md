---
version: alpha
name: GeFi workspace
colors:
  background: '#0B0E1A'
  surface: '#121628'
  raised: '#181D33'
  text: '#F1F3FC'
  muted: '#A3AAC2'
  primary: '#6D5BFF'
  focus: '#B3AAFF'
  success: '#4ADE80'
  warning: '#FBBF24'
  danger: '#F87171'
  control-border: '#7180AC'
typography:
  sans:
    fontFamily: 'Inter, system-ui, sans-serif'
  mono:
    fontFamily: 'JetBrains Mono, ui-monospace, monospace'
rounded:
  DEFAULT: '12px'
  control: '8px'
spacing:
  page-max: '1240px'
  desktop-inline: '28px'
  mobile-inline: '14px'
components:
  button:
    rounded: '8px'
    backgroundColor: '{colors.primary}'
    textColor: '{colors.text}'
  card:
    rounded: '12px'
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
---

# GeFi workspace design context

## Overview

A financial analyst's working model and evidence ledger, for builders and reviewers.
This is a product surface. Preserve PR #215's navy/purple identity, route structure
and fictional Northwind/Atlas entities. The signature is the four independent
provenance, computation, verification and financial-environment labels. Keep routine
controls quiet; do not add a marketing hero, decorative crypto badges or security claims.

English is the currently implemented locale. No country-specific legal or trading
workflow is implemented. Dates/amounts carry the fixture period and USD units;
market and timezone settings are future product contracts.

Runtime CSS is canonical: `src/app/(workspace)/m8.css` owns workspace tokens;
`src/app/globals.css` owns inherited scrollbar tokens. This document mirrors that
source and does not generate CSS. Typography comes from the workspace layout's
Next font variables. Check changed values against CSS, typecheck and rendered UI.

## Colors

`--bg`, `--s1`, `--s2`, `--tx`, `--mu`, `--pri`, `--prit`, `--ok`, `--wa`, and `--bad`
map respectively to background, surface, raised, text, muted, primary, focus,
success, warning and danger above. Status text always carries a label; a green
fixture badge is never a verification receipt. Focus uses `--prit`; interactive control boundaries use `--control-border` (#7180AC), separate from decorative card borders. The final token contrast report covers these declared pairs, not full rendered WCAG compliance. Existing
`--mu2` is secondary text; verify its contrast on the actual surface used.
Scrollbar track/thumb/hover/active live in global CSS so new overflow regions
inherit them; forced colors use system behavior. They have a second, light set for
the public pages (`:root:has(.site)`), with 3.4:1 between thumb and track.

## Typography

Inter carries controls and prose; JetBrains Mono carries IDs, formulas and aligned
numbers. Use tabular figures for comparison. Retain the existing 14px workspace
base, 24px desktop / 20px mobile titles and compact table hierarchy. Do not imply
that fixed-width figures constitute a numerical engine or evidence validation.

## Layout

The persistent desktop sidebar becomes an in-flow navigation disclosure at
1100px. It is not a modal: no focus trap or hidden background. Search stays
available at 390px, and project text wraps rather than losing scope. At 700px
page padding is 14px. The document owns vertical scrolling; tables own horizontal
scrolling. Do not clip `.main` to conceal overflow. Long labels and 200% zoom
must preserve actions and provenance. New tables get captions and column scopes.

## Elevation & Depth

Use tonal surfaces and thin borders. Only transient search results overlay the
page; no decorative shadow layer. Search results stay in a bounded scroll region.

## Shapes

Reuse 12px cards, 8px controls, pill status labels and the existing line icon set.

## Components

Shell, navigation/search helpers and StatePanel are the shared migrated owners.
Navigation links and buttons keep focus rings and deliberate hover states.
Disabled actions explain their unavailable integration. Breadcrumbs use real
ancestor links or plain text; `#` is not an action. Search uses a labelled native
search field, clear button, result list and live count. Escape clears; Tab reaches
results. It is page search, not an authored combobox or a private object service.
Native selects elsewhere are prototype controls; their missing behavior is in
the baseline audit and must not be presented as completed filtering.

Motion does not carry meaning; retain reduced-motion handling. Shared recovery
panels include a next destination. Inline text, not a toast, owns critical errors.

## Do's and Don'ts

- Derive migrated counts from typed records; remove badges without a shared source.
- Keep unknown, unavailable and zero distinct.
- Label fixtures and local calculations; retain exact model/run versions.
- Do not turn a visual role label into an authorization promise.
- Do not copy static success/check badges as proof of testing or service execution.
