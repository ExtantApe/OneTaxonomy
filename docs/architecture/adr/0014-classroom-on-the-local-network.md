# 0014. Instructor mode runs on the classroom's own network

Status: Accepted (owner, 2026-12-31)

## Context

Instructor mode lets a teacher lead a class while students follow and answer on their own devices. Students may be children. A hosted relay would hold traffic from minors and cost money to run.

## Decision

- A separate app, `apps/instructor`, runs a small web server on the local network. There is no hosted service.
- Students answer by choosing only. No free text, names or accounts.
- Everything is held in memory for the length of the class. Only counts can be saved.
- The server is its own crate with no Tauri dependency, with hard limits on requests, joins and guesses, so it can be tested alone.

## Consequences

It works offline and keeps data in the room. It needs a network that lets devices reach each other, and traffic is plain HTTP. A relay is reconsidered only after real classroom tests.
