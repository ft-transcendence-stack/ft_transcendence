# OnBoardme - 42 Transcendence

OnBoardme is a lightweight internal knowledge and onboarding platform built for the 42 Transcendence project. It provides a centralized space to publish technical documentation, find information quickly, discuss topics with teammates, and manage a living knowledge base.

## Project Overview

Documentation is often scattered across chats and documents, and new team members frequently ask the same setup questions. OnBoardme solves this by providing:
* Centralized, searchable technical articles.
* Real-time discussions and live article comments.
* User profiles, friends, and online presence tracking.
* An easy-to-deploy, fully containerized architecture.

## Technical Stack

OnBoardme is built with a modern, API-first architecture:

* **Frontend:** React + CSS Framework
* **Backend:** ASP.NET Core Web API
* **Real-time:** ASP.NET Core SignalR
* **Database:** PostgreSQL
* **ORM:** Entity Framework (EF) Core
* **Infrastructure:** Docker Compose, Nginx (Reverse Proxy & HTTPS)
* **API Documentation:** Swagger / OpenAPI (Swashbuckle)

## Implemented Modules (16 Points)

This project strictly adheres to the 42 Transcendence v21.2 specification, implementing the following core modules:

### Major Modules (2 points each)
1. **Web Framework:** React frontend + ASP.NET Core Web API backend.
2. **Real-time Features:** SignalR for chat, live comments, online presence, and notifications.
3. **User Interaction:** Basic chat, user profiles, and friend management (add/remove/list).
4. **Public API:** A documented REST API (`/api/public/v1`) with API key auth, per-key rate limiting, Swagger docs, and 5+ endpoints.
5. **User Management:** Secure email/password authentication, profile updates, avatars, and online status.

### Minor Modules (1 point each)
6. **ORM:** Entity Framework Core interacting with PostgreSQL.
7. **Notifications:** Comprehensive real-time system for create/update/delete and user events.
8. **Advanced Search:** Keyword search with category/tag filters, sorting, and pagination via EF Core.
9. **File Management:** Secure avatar and article attachment uploads with validation and preview.
10. **Data Export/Import:** JSON/CSV bulk export and validated import capabilities.
11. **Health & Status:** ASP.NET Core health checks, automated PostgreSQL backups, and documented disaster recovery.

## Repository Structure

```
/
├── backend/                # ASP.NET Core Web API backend
├── frontend/               # React frontend application
├── docker-compose.yml      # Docker Compose configuration
├── README.md               # Project overview and documentation
├── .env.example            # Example environment variables
├── .gitignore              # Git ignore rules
``` 
