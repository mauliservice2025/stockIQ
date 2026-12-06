# 08. Customer Relationship Management (CRM)

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Service Reminder Automation, Customer Communication Queues, Templates, and Conversion Analytics*

---

## 1. Suite Overview & Role in System

The **Customer Relationship Management (CRM) Suite** drives repeat workshop footfall, customer retention, and proactive vehicle maintenance. It calculates periodic service due dates based on elapsed time (e.g., 60, 90, 180 days) and estimated daily mileage, generates personalized communication queues, dispatches automated WhatsApp/SMS notifications, and tracks booking conversion rates.

```mermaid
graph TD
    BILL[Customer Billing: Invoice Settled] --> ENGINE[Service Reminder Engine]
    JC[Job Card: Odometer & Service Date] --> ENGINE
    CONFIG[Reminder Configuration: Rules & Intervals] --> ENGINE
    
    ENGINE --> QUEUE[Reminder Processing Queue]
    TEMPLATES[Message Template Master] --> QUEUE
    
    QUEUE -->|SMS / WhatsApp API| CUST[Customer Device]
    QUEUE --> HIST[Reminder History & Audit Log]
    HIST --> REPORT[Reminder Reports & Conversion Metrics]
    REPORT --> DASH[Service Reminder Dashboard]
    
    CUST -->|Books Service| NEW_JC[Downstream: New Job Card Intake]
```

---

## 2. Sub-Modules Detailed Specifications

### 8.1 Service Reminder Dashboard
- **Hash Route:** `#/reminder-dashboard` (Alias: `#/customer-reminders`)
- **Primary View:** Customer Retention & Reminder Campaign Command Center.
- **Purpose:** Central operational hub for the CRM and tele-calling team:
  - Telemetry Counters: Due Today, Overdue (>7 Days), Scheduled This Week, Reminders Dispatched Today, Pending Call Follow-Ups.
  - Conversion Metrics: Retention Rate %, Repeat Service Booking %, Average Days to Return.
  - Interactive Action Panel: One-click batch trigger to process daily reminder dispatch queues.
- **Dependencies:**
  - **Inward Dependencies:**
    - Aggregates data from `service_reminders`, `customer_bills`, and `job_cards`.
  - **Outward Dependencies:** Direct drill-down to [Reminder Processing](#83-reminder-processing) and [Reminder Reports](#85-reminder-reports).

---

### 8.2 Reminder Configuration
- **Hash Route:** `#/reminder-configuration`
- **Primary View:** Automated Service Interval Rules & Trigger Logic Engine.
- **Purpose:** Defines the algorithmic rules determining when a customer's vehicle is due for maintenance:
  - Service Type Triggers:
    - `1st Free Service`: 30 Days or 500–750 KM.
    - `2nd Free Service`: 90 Days or 2,500–3,000 KM.
    - `3rd Free Service`: 180 Days or 5,000–6,000 KM.
    - `Paid General Service`: Every 90 Days or 3,000 KM thereafter.
    - `Monsoon / Summer Checkup`: Seasonal calendar triggers.
  - Escalation Cadence: Advance reminder (-7 days), Due date reminder (Day 0), Overdue follow-up (+7 days, +15 days).
- **Key Fields & Data Model (`reminder_configurations`):**
  - `config_id` (PK), `service_type_name`, `interval_days`, `interval_km`, `advance_notice_days`, `max_reminders_count`, `preferred_channel` (`WHATSAPP`, `SMS`, `CALL`), `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Service Master](04_ITEM_MASTER_SETUP.md) (Service classification linkages).
  - **Outward Dependencies:**
    - Drives the background reminder generation engine creating pending records in [Reminder Processing](#83-reminder-processing).

---

### 8.3 Reminder Processing
- **Hash Route:** `#/reminder-processing`
- **Primary View:** Batch Communication Queue & Tele-Caller Workbench.
- **Purpose:** Operational dispatch queue managing outgoing customer communications:
  - Batch Dispatch: Select all due reminders and execute automated multi-channel sending via integrated SMS / WhatsApp gateways.
  - Manual Call Logging: Tele-callers log customer conversation outcomes:
    - `APPOINTMENT_BOOKED`: Customer scheduled a date; generates provisional workshop booking.
    - `FOLLOW_UP_REQUESTED`: Customer requested callback in 3 days.
    - `SERVICED_ELSEWHERE`: Records competitor/outside servicing reason.
    - `VEHICLE_SOLD`: Updates vehicle ownership master.
- **Key Fields & Data Model (`service_reminders`):**
  - `reminder_id` (PK, e.g., `REM-2026-0812`), `customer_id` (FK), `vehicle_id` (FK), `last_service_id` (FK), `due_date`, `calculated_due_km`, `reminder_stage` (`ADVANCE`, `DUE`, `OVERDUE`), `channel` (`WHATSAPP`, `SMS`, `PHONE`), `call_status`, `call_notes`, `status` (`PENDING`, `SENT`, `FAILED`, `CONVERTED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Reminder Configuration](#82-reminder-configuration).
    - [Message Template Master](#86-message-template-master).
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md) (Supplies last service date and mileage).
  - **Outward Dependencies:**
    - Successful bookings convert directly into [Job Card Management](07_BILLING_AND_JOB_CARD.md).
    - Dispatches write immutable entries into [Reminder History](#84-reminder-history).

---

### 8.4 Reminder History
- **Hash Route:** `#/reminder-history`
- **Primary View:** Communication Audit Trail & Customer Message Log.
- **Purpose:** Complete forensic audit history of every message transmitted to customers:
  - Captures exact message payload, recipient mobile number, gateway delivery status (Delivered, Read, Failed), and caller agent ID.
  - Prevents customer harassment by displaying message frequency and honoring opt-out/DND preferences.
- **Key Fields & Data Model (`reminder_history`):**
  - `history_id` (PK), `reminder_id` (FK), `customer_id` (FK), `channel`, `message_body`, `sent_timestamp`, `delivery_status`, `gateway_response_id`, `dispatched_by_user_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - Populated by [Reminder Processing](#83-reminder-processing).
  - **Outward Dependencies:**
    - Audit defense and tele-calling compliance reporting.

---

### 8.5 Reminder Reports
- **Hash Route:** `#/reminder-reports`
- **Primary View:** Campaign ROI & Customer Re-engagement Analytics.
- **Purpose:** Evaluates the commercial effectiveness of customer relationship activities:
  - Tracks Return on Investment (ROI): Message delivery costs vs. revenue generated from returning vehicles.
  - Channel Performance: WhatsApp conversion rate vs. SMS conversion rate vs. tele-calling conversion rate.
  - Churn Analysis: Identifies customers who have not visited the workshop in >180 days for targeted retention offers.
- **Dependencies:**
  - **Inward Dependencies:** Cross-joins `service_reminders`, `reminder_history`, and subsequent `customer_bills`.
  - **Outward Dependencies:** Feeds executive reviews in [MIS Reports](10_MIS_REPORTS_AND_AUDIT.md).

---

### 8.6 Message Template Master
- **Hash Route:** `#/message-templates`
- **Primary View:** Dynamic Notification Template Builder & Merge Tag Editor.
- **Purpose:** Configures approved WhatsApp Business API and SMS gateway templates with dynamic variable placeholders:
  - Supported Merge Tags:
    - `{CUSTOMER_NAME}`: e.g., "Pravin Patil"
    - `{VEHICLE_REG_NO}`: e.g., "MH-14-DL-2026"
    - `{VEHICLE_MODEL}`: e.g., "Honda Activa 6G"
    - `{DUE_DATE}`: e.g., "25-Nov-2026"
    - `{FACILITY_NAME}`: e.g., "Mauli Service Center - I"
    - `{FACILITY_PHONE}`: e.g., "9876543210"
    - `{BOOKING_LINK}`: Shortened dynamic URL for online self-scheduling.
- **Key Fields & Data Model (`message_templates`):**
  - `template_id` (PK), `template_name`, `channel_type` (`WHATSAPP`, `SMS`, `EMAIL`), `template_body`, `external_gateway_template_id`, `is_approved`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - Consumed by [Reminder Processing](#83-reminder-processing) for rendering dynamic outbound message text.

---

*Next Module Reference: [09_HUMAN_RESOURCES_HR.md](09_HUMAN_RESOURCES_HR.md)*

