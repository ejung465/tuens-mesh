# Tuens Mesh

**Map your security camera blind spots in minutes.**

Setting up security cameras is easy. Knowing what they *can't* see is hard. Tuens Mesh combines **AR room scanning** with **AI-powered camera analysis** to build a complete coverage map of any space — showing exactly where each camera is, what it sees (its field of view), and critically, the **blind spots** no camera covers.

---

## The Problem

Homeowners and businesses install cameras throughout offices and homes, but there's no easy tool to verify coverage. People discover blind spots the hard way — after an incident. There's no accessible software to map out gaps in a security camera system *before* they matter.

## The Solution

A mobile app that lets anyone audit their camera coverage in minutes:

1. **Scan the room** — Use your phone's AR capabilities to capture the geometry of a space (walls, dimensions, layout).
2. **Add your cameras** — Upload a still image from each camera's feed plus its approximate location.
3. **AI localization** — The app analyzes each feed against the scanned room to pinpoint the camera's exact position and orientation.
4. **Coverage & blind spots** — Tuens Mesh estimates each camera's field of view, renders the combined coverage "mesh," and highlights the uncovered blind spots — so you can reposition or add cameras for complete coverage.

## Core Features (Planned)

- 📐 **AR room scanning** & 3D reconstruction
- 📷 **Camera localization** from a single feed image
- 🔦 **Field-of-view estimation** per camera
- 🕳️ **Blind spot / coverage-gap detection** and visualization
- 🗺️ **Multi-camera coverage mesh** across an entire property
- 💡 **Placement recommendations** to close coverage gaps

## Status

🚧 **Early development** — project scaffolding. Architecture and tech stack are being finalized.

## Tech Stack (TBD)

To be decided. Candidate areas:

- **AR scanning:** ARKit (iOS) / ARCore (Android) / WebXR / cross-platform (React Native, Flutter, Unity)
- **AI vision:** camera localization, pose estimation, and FOV inference from feed imagery
- **Geometry engine:** field-of-view projection and blind-spot computation over the scanned mesh

---

*This project is in active design. Contributions and ideas welcome.*
