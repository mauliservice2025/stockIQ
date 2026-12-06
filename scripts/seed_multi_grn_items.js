const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://postgres:postgres@localhost:5432/stockiq' });

async function seed() {
  console.log('Seeding 5 items with 2 Qty in GRN-KHU-2026-001...');

  // Ensure GRN-KHUSHI-01 exists for SUP-KHUSHI-002
  await pool.query(`
    INSERT INTO goods_receipt_notes (
      id, grn_number, plant_id, warehouse_id, supplier_id, supplier_name,
      invoice_no, challan_no, received_date, received_by, inspection_status, status,
      grn_type, total_gross_amount, total_taxable_amount, total_tax_amount, total_net_amount
    ) VALUES (
      'GRN-KHUSHI-01', 'GRN-KHU-2026-001', 'PLANT-01', 'WH-MSC-001', 'SUP-KHUSHI-002', 'Khushi Enterprises',
      'INV-KHU-2026-904', 'DC-KHU-771', NOW() - INTERVAL '2 days', 'Storekeeper', 'APPROVED', 'APPROVED',
      'DIRECT', 830.00, 830.00, 149.40, 979.40
    ) ON CONFLICT (id) DO UPDATE SET
      invoice_no = 'INV-KHU-2026-904',
      challan_no = 'DC-KHU-771',
      status = 'APPROVED';
  `);

  // Remove existing items and add the 5 items with 2 qty each
  await pool.query("DELETE FROM grn_items WHERE grn_id = 'GRN-KHUSHI-01'");

  const items = [
    { id: 'GI-KHU-01', item_id: 'ITEM-2W-001', item_code: 'ITEM-2W-001', item_name: 'Front Brake Pad Set (Disc)', uom: 'SET', batch: 'LOT-KHU-01', qty: 2, unit_cost: 100.00, tax_rate: 18.0 },
    { id: 'GI-KHU-02', item_id: 'ITEM-2W-002', item_code: 'ITEM-2W-002', item_name: 'Rear Brake Shoe Set', uom: 'SET', batch: 'LOT-KHU-02', qty: 2, unit_cost: 80.00, tax_rate: 18.0 },
    { id: 'GI-KHU-03', item_id: 'ITEM-2W-003', item_code: 'ITEM-2W-003', item_name: 'Engine Oil 10W-30 1L (4T)', uom: 'NOS', batch: 'LOT-KHU-03', qty: 2, unit_cost: 100.00, tax_rate: 18.0 },
    { id: 'GI-KHU-04', item_id: 'ITEM-2W-004', item_code: 'ITEM-2W-004', item_name: 'Activa 6G Foam Air Filter', uom: 'NOS', batch: 'LOT-KHU-04', qty: 2, unit_cost: 60.00, tax_rate: 18.0 },
    { id: 'GI-KHU-05', item_id: 'ITEM-2W-005', item_code: 'ITEM-2W-005', item_name: 'Jupiter 125 Paper Air Filter', uom: 'NOS', batch: 'LOT-KHU-05', qty: 2, unit_cost: 75.00, tax_rate: 18.0 }
  ];

  for (const it of items) {
    const taxable = it.qty * it.unit_cost;
    const tax = taxable * (it.tax_rate / 100);
    const net = taxable + tax;
    await pool.query(`
      INSERT INTO grn_items (
        id, grn_id, item_id, item_code, item_name, uom, batch_number,
        received_qty, accepted_qty, unit_cost, tax_rate, taxable_amount, net_amount
      ) VALUES ($1, 'GRN-KHUSHI-01', $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, $11)
    `, [it.id, it.item_id, it.item_code, it.item_name, it.uom, it.batch, it.qty, it.unit_cost, it.tax_rate, taxable, net]);
  }

  console.log('Seeded 5 items with 2 qty each successfully.');

  // Also seed a sample GRN for 001 - Uttam Supplier
  await pool.query(`
    INSERT INTO goods_receipt_notes (
      id, grn_number, plant_id, warehouse_id, supplier_id, supplier_name,
      invoice_no, challan_no, received_date, received_by, inspection_status, status,
      grn_type, total_gross_amount, total_taxable_amount, total_tax_amount, total_net_amount
    ) VALUES (
      'GRN-UTTAM-01', 'GRN-UTT-2026-001', 'PLANT-01', 'WH-MSC-001', 'SUP-001-UTTAM', 'Uttam Supplier',
      'INV-UTT-2026-101', 'DC-UTT-501', NOW() - INTERVAL '3 days', 'Storekeeper', 'APPROVED', 'APPROVED',
      'DIRECT', 560.00, 560.00, 100.80, 660.80
    ) ON CONFLICT (id) DO UPDATE SET
      invoice_no = 'INV-UTT-2026-101',
      challan_no = 'DC-UTT-501',
      status = 'APPROVED';
  `);

  await pool.query("DELETE FROM grn_items WHERE grn_id = 'GRN-UTTAM-01'");
  const uttamItems = [
    { id: 'GI-UTT-01', item_id: 'ITEM-2W-006', item_code: 'ITEM-2W-006', item_name: 'NGK Spark Plug CPR8EA-9', uom: 'NOS', batch: 'LOT-UTT-01', qty: 2, unit_cost: 150.00, tax_rate: 18.0 },
    { id: 'GI-UTT-02', item_id: 'ITEM-2W-007', item_code: 'ITEM-2W-007', item_name: 'VRLA Battery 12V 5Ah', uom: 'NOS', batch: 'LOT-UTT-02', qty: 2, unit_cost: 130.00, tax_rate: 18.0 }
  ];
  for (const it of uttamItems) {
    const taxable = it.qty * it.unit_cost;
    const tax = taxable * (it.tax_rate / 100);
    const net = taxable + tax;
    await pool.query(`
      INSERT INTO grn_items (
        id, grn_id, item_id, item_code, item_name, uom, batch_number,
        received_qty, accepted_qty, unit_cost, tax_rate, taxable_amount, net_amount
      ) VALUES ($1, 'GRN-UTTAM-01', $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, $11)
    `, [it.id, it.item_id, it.item_code, it.item_name, it.uom, it.batch, it.qty, it.unit_cost, it.tax_rate, taxable, net]);
  }
  console.log('Seeded sample GRN for Uttam Supplier successfully.');

  await pool.end();
}

seed().catch(console.error);

