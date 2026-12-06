# Button & Action Patterns
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Reusable Button Specifications & States*

## 1. Button Variants & Classes

| Variant Class | Visual Styling | Height | Typical Usage |
| :--- | :--- | :--- | :--- |
| `.btn.btn-primary` | Solid Indigo Gradient (`--gradient-primary`), White text, Subtle glow | 32px | Primary submission, save, create new record |
| `.btn.btn-secondary` | Surface elevated, border subtle, text primary | 32px | Cancel, dismiss modal, back navigation |
| `.btn.btn-outline` | Transparent bg, border medium, primary text on hover | 32px | Filter toggles, export actions, secondary actions |
| `.btn.btn-danger` | Red background (`--color-danger`), white text | 32px | Destructive deletes, void operations |
| `.btn.btn-sm` | Compact button | 28px | Table row actions, inline triggers, toolbar buttons |
| `.btn-icon` | Square icon button (28px x 28px) | 28px | Edit (pencil), lock (padlock), delete (trash) |

---

## 2. Interactive States & Hover Behaviors
- **Hover:** `transform: translateY(-1px)`, increased shadow elevation, border accentuation.
- **Active / Pressed:** `transform: translateY(0)`, slight inset shadow.
- **Disabled:** `opacity: 0.5`, `cursor: not-allowed`, `pointer-events: none`.
