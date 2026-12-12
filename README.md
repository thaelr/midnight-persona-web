# Midnight Persona Web

The web application of Midnight Persona, a conversational AI product available through Web and Telegram. Both applications share accounts, conversations, purchases, and access rights.

[Live application](https://midnightpersona.app/) · [Video demo](https://pub-1863c2a4b9864fcd80f148c91a30abf7.r2.dev/midnight-persona-demo-original.mp4)

## Architecture

The application is written in TypeScript using React, Vite, TanStack Query, and Motion.

Business logic and persistent state are managed by the backend. API types are generated from the Gateway's OpenAPI contract. Private queries, pending operations, and locally stored state are scoped to the current account.

## Navigation and motion

Transitions between the character catalog, character profiles, and conversations can be interrupted or reversed. New animations continue from the current visual state.

Screen transitions are coordinated with component rendering and video frame readiness. Background video playback and loading are suspended when the background is hidden. Static alternatives are used for reduced-motion and data-saving preferences.

## Conversations and media

Conversation state combines message history, outgoing messages, server events, and operation statuses.

Outgoing messages retain their original identifiers across retries and reloads. Lost responses are reconciled against server history, and gaps in the event sequence trigger state resynchronization.

Photographs, videos, and commercial actions are presented through interactive panels within the conversation history. Content updates preserve panel geometry and scroll position. Images are decoded before replacing the visible frame.

Video delivery can include the sequential presentation of a source photograph and its animation, without interrupting manual navigation through previously acquired content.

## Authentication and continuity

The application supports anonymous sessions and authentication through Google, Telegram, and email.

Registration can be initiated during a conversation or purchase. The application restores the original operation, navigation target, and relevant conversation state after authentication.

Transitions from Telegram retain their destination across authentication and ownership checks. Outdated authentication callbacks cannot resume operations under a different account.

## Commerce

Purchase attempts are stored before submission and retain their identifiers across reloads, external checkout, and interrupted requests. Concurrent submissions are coordinated across browser tabs where supported.

Purchases initiated from a media panel preserve their context, allowing the original content delivery to continue after fulfillment.

## Application lifecycle

The application is installable as a PWA and supports English, Russian, and Arabic, including right-to-left layouts.

Service Worker updates require confirmation from open tabs and are deferred during active operations, message composition, or video playback. Private application data is excluded from the Service Worker cache.

## Testing

Playwright tests cover both product flows and interface behavior, including interrupted animations, focus restoration, scroll position, media panel geometry, and delayed media loading.

Motion tests include CPU and network throttling, rapid navigation, and reduced-motion preferences.

A separate integration suite runs the browser against the actual Gateway and PostgreSQL, testing conversation processing, account continuity, purchases, and operation recovery.

## Related

[Midnight Persona Backend](https://github.com/thaelr/midnight-persona-backend)

[Project case study](https://thaelr.com)
