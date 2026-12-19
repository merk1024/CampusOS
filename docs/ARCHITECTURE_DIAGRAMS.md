# CampusOS: архитектурные диаграммы

Диаграммы описывают версию `v0.4.0-predefense` (коммит слияния `cd7e69d`) и совпадают с кодом: имена таблиц — из `backend/database/schema.postgres.sql` и миграций в `backend/config/database.js`, шаги последовательностей — из `backend/routes/grades.js` и `backend/routes/schedule.js`. PNG-версии лежат в `docs/diagrams/`.

## 1. Контекст системы

```mermaid
flowchart LR
    S([Student]) -->|timetable, courses, own grades and attendance| C[CampusOS]
    T([Teacher]) -->|own courses: attendance, exams, grades, topics| C
    A([Administrator]) -->|users, import, reports, security center| C
    C -.->|CSV/TSV exports, read-only reconciliation| U[(University systems: PMS, OCS)]
    C -->|alerts, optional webhook| M[Monitoring]
```

Связь с PMS/OCS пунктирная: на текущем этапе это только импорт и сверка выгрузок, живого обмена нет.

## 2. Контейнеры и развёртывание

```mermaid
flowchart TB
    subgraph Client["Browser: desktop or phone"]
        UI["React 19 + Vite SPA<br/>role navigation, course context in URL"]
    end
    subgraph Render["Render, region Oregon"]
        FE["Static site<br/>campusos-staging-frontend<br/>CSP, HSTS, X-Frame-Options"]
        API["Node.js 22 + Express API<br/>campusos-staging-api<br/>health: /ready"]
        DB[("PostgreSQL<br/>campusos-staging-db")]
    end
    subgraph Ops["Operator side"]
        CLI["audit-integrity CLI"]
        CP["Checkpoint file<br/>kept outside DB write access"]
    end
    GH["GitHub: merk1024/CampusOS<br/>CI: tests, lint, build, e2e"] -->|blueprint sync, auto-deploy| Render
    UI -->|loads| FE
    UI -->|HTTPS, HttpOnly session cookie| API
    API -->|SQL, migrations| DB
    CLI --> DB
    CLI --> CP
```

## 3. Последовательность: преподаватель сохраняет оценку

```mermaid
sequenceDiagram
    actor T as Teacher
    participant UI as React UI
    participant API as Express API
    participant P as accessPolicy
    participant DB as PostgreSQL
    T->>UI: enters grade 87 for a student
    UI->>API: POST /api/grades (cookie, trusted Origin)
    API->>API: auth: verify JWT, session_version, role
    API->>API: validate examId, studentId, grade 0..100
    API->>DB: BEGIN
    API->>DB: SELECT exam ... FOR UPDATE
    API->>DB: SELECT course ... FOR UPDATE
    API->>P: can(user, exam.manage, exam + teacher_id)
    alt not the course teacher
        P-->>API: false
        API->>DB: ROLLBACK
        API-->>UI: 403 Access denied
    else allowed
        API->>DB: check student is assigned to exam
        API->>DB: INSERT or UPDATE grades
        API->>DB: INSERT grade_audit_log (old and new value)
        API->>DB: INSERT system_audit_log + hash chain entry
        API->>DB: COMMIT
        API-->>UI: 200 Grade saved
    end
```

Если запись аудита не удалась, транзакция откатывается и оценка не сохраняется.

## 4. Последовательность: проверка конфликта расписания

```mermaid
sequenceDiagram
    actor T as Teacher or admin
    participant API as Express API
    participant DB as PostgreSQL
    T->>API: POST /api/schedule (day, slot, group, course, room)
    API->>API: validate day and time slot, resolve course
    API->>DB: course owned by teacher? (admin skips)
    API->>DB: BEGIN
    API->>DB: pg_advisory_xact_lock (serialize timetable writes)
    API->>DB: SELECT entries with same day and slot
    alt same audience, or same room / teacher in another course
        API->>DB: ROLLBACK
        API-->>T: 409 conflict: audience, room or teacher
    else free, or joint lecture of the same course
        API->>DB: INSERT schedule
        API->>DB: INSERT system_audit_log
        API->>DB: COMMIT
        API-->>T: 201 created
    end
```

## 5. Модель данных (учебное ядро)

```mermaid
erDiagram
    USERS ||--o{ COURSES : "teaches (teacher_id)"
    USERS ||--o{ COURSE_ENROLLMENTS : "enrolls"
    COURSES ||--o{ COURSE_ENROLLMENTS : "has"
    COURSES ||--o| COURSE_CONTENT : "topics and materials"
    COURSES ||--o{ SCHEDULE : "scheduled as"
    USERS ||--o{ SCHEDULE : "individual entry"
    SCHEDULE ||--o{ ATTENDANCE : "marked for"
    ATTENDANCE ||--o{ ATTENDANCE_AUDIT_LOG : "history"
    COURSES ||--o{ EXAMS : "assessed by"
    EXAMS ||--o{ EXAM_STUDENTS : "assigned to"
    EXAMS ||--o{ GRADES : "graded"
    GRADES ||--o{ GRADE_AUDIT_LOG : "history"
    COURSES ||--o{ ASSIGNMENTS : "has"
    ASSIGNMENTS ||--o{ ASSIGNMENT_SUBMISSIONS : "receives"
    COURSES ||--o{ ANNOUNCEMENTS : "course scope"
    USERS ||--o{ SYSTEM_AUDIT_LOG : "changed_by"
    USERS ||--o| MFA_FACTORS : "admin TOTP"

    USERS {
        int id PK
        text student_id UK
        text email UK
        text role
        int session_version
        bool is_active
    }
    COURSES {
        int id PK
        text code UK
        int teacher_id FK
    }
    COURSE_ENROLLMENTS {
        int student_id FK
        int course_id FK
    }
    COURSE_CONTENT {
        int course_id PK
        text topics
        text materials
        int updated_by FK
    }
    SCHEDULE {
        int id PK
        text day
        text time_slot
        text group_name
        text audience_type
        int course_id FK
        text room
    }
    ATTENDANCE {
        int id PK
        int schedule_id FK
        text student_id
        date date
        text status
    }
    EXAMS {
        int id PK
        int course_id FK
        int created_by FK
    }
    GRADES {
        int id PK
        int exam_id FK
        text student_id
        int grade
        int graded_by FK
    }
    SYSTEM_AUDIT_LOG {
        int id PK
        text entity_type
        text action
        int changed_by FK
        text request_id
    }
```

В схеме есть и вспомогательные таблицы, не показанные выше: `notification_inbox`, `job_queue`, `schema_migrations`, `mfa_recovery_codes`, `mfa_challenges`, `audit_integrity_head`, `audit_integrity_entries`. Ключи уникальности: одна оценка на студента в экзамене (`UNIQUE(exam_id, student_id)`), одна отметка на занятие в день (`UNIQUE(schedule_id, student_id, date)`), одна запись на курс (`UNIQUE(student_id, course_id)`).
