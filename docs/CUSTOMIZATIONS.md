# Raidtech customizations of Honey

Raidtech Hub is based on [Honey](https://github.com/dani3l0/honey) by dani3l0. This file lists what Raidtech changed.

## Interface

- Smoother service hover: slight lift, shadow and a subtle blue glow in dark mode.
- Icons grow slightly on hover on devices with a mouse.
- Light space particles, only when dark mode is active.
- Particles are disabled when animations are turned off or when the system asks for reduced motion.
- Raidtech branding (icon, backgrounds, texts).

## Features

- Express backend serving the app and an API (`server.js`, `routes/`, `lib/`).
- Authentik sign-in through OpenID Connect, with an administrator group.
- Admin edit mode: add, edit, delete and reorder services from the interface.
- Uptime Kuma integration: create, update and remove monitors, synchronized with the public status page.
- Raidtech Roadmap page (ShipShipShip): browse entries, vote, react, release notifications, image viewer.
