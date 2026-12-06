# Complete QA Testing & Validation Matrix
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Acceptance Criteria, Test Scenarios & Edge Cases*

## 1. Test Verification Matrix

| Test ID | Module | Scenario Tested | Input Preconditions | Expected Outcome | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-DASH-001** | Dashboard | Metric Card Valuation Computation | Balances exist for active plant | Valuation matches sum(on_hand * rate) exactly | VERIFIED |
| **TC-DASH-002** | Dashboard | Multi-Plant Dynamic Filtering | Switch plant from ALL to PLANT-01 | Cards, tables, and charts refresh instantly for PLANT-01 | VERIFIED |
| **TC-DASH-003** | Dashboard | Quick PR Creation from Shortage Queue | Click "+ Quick PR" on low-stock item | Modal pre-populates item info; on submit generates PR-YYYY-XXX | VERIFIED |
| **TC-AUTH-001** | Security | Admin Authentication & Session Setup | Valid credentials for Admin | JWT/Session created, user profile loaded, redirected to #/dashboard | VERIFIED |
| **TC-AUTH-002** | Security | Unauthorized Access Rejection | Attempt navigation without session | Router redirects to #/login with error toast | VERIFIED |
| **TC-INV-001** | Inventory | Stock Deduction on Invoice Finalization | Spare parts billed in Job Card | On-hand quantity decrements instantly in target bin | VERIFIED |
| **TC-INV-002** | Inventory | Negative Stock Boundary Block | Attempt billing 50 units when 10 available | Error alert blocks transaction: "Insufficient available stock" | VERIFIED |
| **TC-STORE-001**| Stores | Hierarchical Location Traversal | Facility $ightarrow$ Store $ightarrow$ Rack $ightarrow$ Shelf $ightarrow$ Bin | Cascade dropdown filters child options accurately | VERIFIED |
| **TC-PDF-001** | Billing | Invoice PDF Document Generation | Click "Print Invoice" on completed bill | `html2pdf.js` compiles clean A4 white invoice with barcode | VERIFIED |
