import { InventoryBatch, InventoryTransaction, ItemStock } from '../models/index.js';

// Callers serialize changes using the inventory scope lock.
export async function postInventoryPurchase({ item, hostel_id, scope, user_id, notes, unit, transaction }) {
  const quantity = Number(item.quantity);
  const unit_price = Number(item.unit_price);
  const date = new Date();
  const batch = await InventoryBatch.create({
    item_id: item.item_id, hostel_id, ...scope, quantity_purchased: quantity,
    quantity_remaining: quantity, unit_price, purchase_date: date, status: 'active',
  }, { transaction });
  const movement = await InventoryTransaction.create({
    item_id: item.item_id, hostel_id, ...scope, store_id: item.store_id,
    transaction_date: batch.purchase_date, quantity, unit, unit_price,
    transaction_type: 'purchase', recorded_by: user_id, notes,
  }, { transaction });
  const stock = await ItemStock.findOne({
    where: { item_id: item.item_id, ...scope }, transaction, lock: transaction.LOCK.UPDATE,
  });
  if (stock) {
    await stock.increment('current_stock', { by: quantity, transaction });
    await stock.update({ last_purchase_date: date }, { transaction });
  } else {
    await ItemStock.create({ item_id: item.item_id, hostel_id, ...scope, current_stock: quantity,
      minimum_stock: 0, last_purchase_date: date }, { transaction });
  }
  return { batch, movement };
}
