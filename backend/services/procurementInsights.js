// Procurement insights: supplier delivery, savings, competition, unpaid invoices and step-by-step turnaround.
import { Op } from 'sequelize';
import { InventoryHostel, Inventory } from '../models/index.js';
import * as P from '../models/procurement.js';
import { loadScope } from '../routes/oversight.js';
import {
  amount, bar, bars, column, dateCell, day, daysBetween, lastMonths, metric, money, person, plural, status, sum, table, today,
} from './insightFormat.js';

const DAY = 86400000;
const rows = (model, where) => model.findAll({ where, raw: true });
const inside = values => ({ [Op.in]: values });
const by = (list, key) => list.reduce((map, row) => map.set(row[key], [...(map.get(row[key]) || []), row]), new Map());
const oneBy = (list, key) => new Map(list.map(row => [row[key], row]));
const latest = dates => dates.filter(Boolean).map(value => new Date(value)).sort((a, b) => b - a)[0] || null;
const earliest = dates => dates.filter(Boolean).map(value => new Date(value)).sort((a, b) => a - b)[0] || null;
const average = values => values.length ? sum(values, value => value) / values.length : null;
const days = value => value === null ? '—' : `${value.toFixed(1)} days`;
const percent = (part, whole) => whole > 0 ? `${Math.round(part / whole * 100)}%` : '—';
const daysCell = value => ({ text: days(value), sort: value ?? -1 });
const num = value => Number(value) || 0;
const signed = value => ({ ...amount(value), text: `${value < 0 ? '−' : ''}${money(Math.abs(value))}` });

// Admin reads every inventory. Principal and Associate Warden read only inventories whose hostels
// are all inside their assignment, so a shared store never leaks another hostel's spending.
async function inventoryScope(req) {
  const all = (await Inventory.findAll({ attributes: ['id'], raw: true })).map(row => row.id);
  if (req.user.role === 'admin') return all;
  const allowed = new Set((await loadScope(req.user)).hostels.map(hostel => hostel.id));
  const links = by(await InventoryHostel.findAll({ attributes: ['inventory_id', 'hostel_id'], raw: true }), 'inventory_id');
  return all.filter(id => links.get(id)?.every(link => allowed.has(link.hostel_id)));
}

async function load(inventoryIds) {
  const scope = { inventory_id: inside(inventoryIds) };
  const [requests, orders, allocations] = await Promise.all([rows(P.ProcurementRequest, scope), rows(P.ProcurementOrder, scope), rows(P.ProcurementRoundAllocation, scope)]);
  const orderIds = orders.map(row => row.id);
  const roundLines = await rows(P.ProcurementRoundLine, { id: inside(allocations.map(row => row.round_line_id)) });
  const roundIds = [...new Set(roundLines.map(row => row.round_id))];
  const [requestLines, decisions, rounds, roundRequests, invitations, quotes, awards, orderLines, awardLines, dispatches, receipts, invoices, payments] = await Promise.all([
    rows(P.ProcurementRequestLine, { request_id: inside(requests.map(row => row.id)) }),
    rows(P.ProcurementDecision, { request_id: inside(requests.map(row => row.id)) }),
    rows(P.ProcurementRound, { id: inside(roundIds) }),
    rows(P.ProcurementRoundRequest, { round_id: inside(roundIds) }),
    rows(P.ProcurementInvitation, { round_id: inside(roundIds) }),
    rows(P.ProcurementQuote, { round_id: inside(roundIds), status: 'submitted' }),
    rows(P.ProcurementAward, { round_id: inside(roundIds) }),
    rows(P.ProcurementOrderLine, { order_id: inside(orderIds) }),
    rows(P.ProcurementAwardLine, scope),
    rows(P.ProcurementDispatch, { order_id: inside(orderIds) }),
    rows(P.ProcurementReceipt, { order_id: inside(orderIds) }),
    rows(P.ProcurementInvoice, { order_id: inside(orderIds) }),
    rows(P.ProcurementPayment, { order_id: inside(orderIds) }),
  ]);
  const receiptLines = await rows(P.ProcurementReceiptLine, { receipt_id: inside(receipts.map(row => row.id)) });
  const invoiceIds = invoices.map(row => row.id);
  const [adjustments, invoiceLines, paymentLinks] = await Promise.all([
    rows(P.ProcurementReceiptAdjustment, { receipt_line_id: inside(receiptLines.map(row => row.id)) }),
    rows(P.ProcurementInvoiceLine, { invoice_id: inside(invoiceIds) }),
    rows(P.ProcurementPaymentAllocation, { invoice_id: inside(invoiceIds) }),
  ]);
  const credits = await rows(P.ProcurementFinanceCredit, { invoice_line_id: inside(invoiceLines.map(row => row.id)) });
  return { requests, requestLines, decisions, allocations, roundLines, rounds, roundRequests, invitations, quotes, awards, orders,
    orderLines, awardLines, dispatches, receipts, receiptLines, adjustments, invoices, invoiceLines, payments, paymentLinks, credits };
}

// Each order with what was accepted, when it was complete, and each line's value.
function deliveries(data) {
  const receiptOf = oneBy(data.receipts, 'id');
  const corrected = by(data.adjustments.filter(row => row.kind === 'correction'), 'receipt_line_id');
  const received = by(data.receiptLines, 'order_line_id');
  const lines = by(data.orderLines, 'order_id');
  const now = new Date();
  return data.orders.map(order => {
    const own = (lines.get(order.id) || []).map(line => {
      const parts = received.get(line.id) || [];
      const ordered = num(line.quantity) - num(line.cancelled_quantity);
      const accepted = sum(parts, part => num(part.accepted_quantity) - sum(corrected.get(part.id) || [], row => row.quantity));
      return { ...line, ordered, accepted, arrivals: parts.map(part => receiptOf.get(part.receipt_id)?.received_at) };
    }).filter(line => line.ordered > 0);
    const complete = own.length > 0 && own.every(line => line.accepted >= line.ordered - 0.005);
    const completedAt = complete ? latest(own.flatMap(line => line.arrivals)) : null;
    const due = day(order.expected_at);
    const late = completedAt ? Math.max(0, daysBetween(due, day(completedAt))) : own.length && new Date(order.expected_at) < now ? daysBetween(due, today()) : null;
    return { ...order, lines: own, completedAt, late, judged: completedAt !== null || (own.length > 0 && new Date(order.expected_at) < now),
      onTime: completedAt !== null && day(completedAt) <= due };
  });
}

function invoiceBalances(data) {
  const paymentOf = oneBy(data.payments, 'id');
  const lineInvoice = new Map(data.invoiceLines.map(row => [row.id, row.invoice_id]));
  const credited = new Map();
  for (const credit of data.credits) {
    const id = lineInvoice.get(credit.invoice_line_id);
    credited.set(id, (credited.get(id) || 0) + num(credit.amount));
  }
  const linked = by(data.paymentLinks, 'invoice_id');
  return data.invoices.map(invoice => {
    const live = (linked.get(invoice.id) || []).map(link => ({ ...paymentOf.get(link.payment_id), allocated: num(link.amount) })).filter(row => !row.reversed_at);
    const paid = sum(live, row => row.kind === 'refund' ? -row.allocated : row.allocated);
    const balance = Math.round((num(invoice.total) - (credited.get(invoice.id) || 0) - paid) * 100) / 100;
    return { ...invoice, balance, paidAt: balance <= 0 ? latest(live.map(row => row.payment_date)) : null };
  });
}

// Every step as { done: [{ start, end }], open: [{ label, since, to }] }.
function turnaround(data, delivered, invoices, profiles) {
  const step = (name, waitingOn) => ({ name, waitingOn, done: [], open: [] });
  const finish = (target, start, end) => { if (start && end) target.done.push({ end: new Date(end), days: Math.max(0, (new Date(end) - new Date(start)) / DAY) }); };
  const wait = (target, since, label, to) => { if (since) target.open.push({ label, since: new Date(since), to }); };

  const approval = step('Requirement approval', 'Admin');
  const sourcing = step('Sourcing', 'Admin');
  const quoting = step('Quoting', 'Supplier');
  const award = step('Award', 'Admin');
  const dispatch = step('Dispatch', 'Supplier');
  const delivery = step('Delivery', 'Mess receiving');
  const invoicing = step('Invoicing', 'Admin');
  const invoiceApproval = step('Invoice approval', 'Admin');
  const payment = step('Payment', 'Admin');
  const onboarding = step('Supplier onboarding', 'Admin');
  const cycle = step('Whole cycle', '');
  const now = new Date();

  const decisionOf = oneBy(data.decisions, 'request_id');
  const newest = new Map();
  for (const request of data.requests) if (!(newest.get(request.code)?.revision > request.revision)) newest.set(request.code, request);
  const roundOf = oneBy(data.rounds, 'id');
  const openedFor = by(data.roundRequests.filter(row => ['published', 'awarded'].includes(roundOf.get(row.round_id)?.status)), 'request_id');
  const requestPath = request => `/procurement/requirements?request_id=${request.id}&inventory_id=${request.inventory_id}`;
  for (const request of data.requests) {
    const decision = decisionOf.get(request.id);
    const current = newest.get(request.code).id === request.id;
    if (decision && decision.decision !== 'withdrawn') finish(approval, request.submitted_at, decision.createdAt);
    else if (current && request.status === 'submitted') wait(approval, request.submitted_at, request.code, requestPath(request));
    if (decision?.decision === 'approved') {
      const opened = earliest((openedFor.get(request.id) || []).map(row => roundOf.get(row.round_id).opens_at));
      if (opened) finish(sourcing, decision.createdAt, opened);
      else if (current) wait(sourcing, decision.createdAt, request.code, requestPath(request));
    }
  }

  const quotesBy = by(data.quotes, 'round_id');
  const awardOf = oneBy(data.awards, 'round_id');
  for (const invitation of data.invitations) {
    const round = roundOf.get(invitation.round_id);
    const first = earliest((quotesBy.get(invitation.round_id) || []).filter(quote => quote.supplier_id === invitation.supplier_id).map(quote => quote.submitted_at));
    if (first) finish(quoting, invitation.sent_at, first);
    else if (round?.status === 'published' && new Date(round.closes_at) > now) wait(quoting, invitation.sent_at, `${round.code} quotation`, `/procurement/rounds/${round.id}`);
  }
  for (const round of data.rounds) {
    const made = awardOf.get(round.id);
    if (made) finish(award, round.closes_at, made.createdAt);
    else if (round.status === 'published' && new Date(round.closes_at) <= now) wait(award, round.closes_at, round.code, `/procurement/rounds/${round.id}/compare`);
  }

  const sent = by(data.dispatches, 'order_id');
  for (const order of delivered) {
    const to = `/procurement/orders/${order.id}`;
    const first = earliest((sent.get(order.id) || []).map(row => row.dispatched_at));
    if (first) finish(dispatch, order.createdAt, first);
    if (order.completedAt) finish(delivery, order.createdAt, order.completedAt);
    else if (order.lines.length) wait(first ? delivery : dispatch, first || order.createdAt, order.code, to);
  }

  const invoiceOf = oneBy(data.invoices.filter(row => row.status !== 'voided'), 'id');
  const billed = new Map(data.invoiceLines.map(line => [line.receipt_line_id, invoiceOf.get(line.invoice_id)]).filter(([, invoice]) => invoice));
  const receiptLines = by(data.receiptLines, 'receipt_id');
  for (const receipt of data.receipts) {
    const accepted = (receiptLines.get(receipt.id) || []).filter(line => num(line.accepted_quantity) > 0);
    if (!accepted.length) continue;
    const entered = earliest(accepted.map(line => billed.get(line.id)?.createdAt));
    if (entered) finish(invoicing, receipt.received_at, entered);
    else wait(invoicing, receipt.received_at, receipt.code, `/procurement/orders/${receipt.order_id}`);
  }
  for (const invoice of invoices) {
    const to = `/procurement/invoices/${invoice.id}`;
    if (invoice.status === 'approved') {
      finish(invoiceApproval, invoice.createdAt, invoice.decided_at);
      if (invoice.paidAt) finish(payment, invoice.decided_at, invoice.paidAt);
      else if (invoice.balance > 0) wait(payment, invoice.decided_at, invoice.invoice_number, to);
    } else if (invoice.status !== 'voided') wait(invoiceApproval, invoice.createdAt, invoice.invoice_number, to);
  }

  for (const profile of profiles) {
    if (profile.activated_at) finish(onboarding, profile.submitted_at, profile.activated_at);
    else if (profile.onboarding_status === 'to_verify') wait(onboarding, profile.submitted_at, profile.legal_name || profile.code, `/procurement/suppliers/${profile.supplier_id}`);
  }

  // Requirement submitted to the order's last payment, once nothing on the order is left to pay.
  const awardLineOf = oneBy(data.awardLines, 'id');
  const allocationOf = oneBy(data.allocations, 'id');
  const requestOfLine = new Map(data.requestLines.map(line => [line.id, data.requests.find(request => request.id === line.request_id)]));
  const invoicesBy = by(invoices.filter(row => row.status !== 'voided'), 'order_id');
  for (const order of delivered) {
    const bills = invoicesBy.get(order.id) || [];
    if (!order.completedAt || !bills.length || bills.some(bill => !bill.paidAt)) continue;
    const started = earliest(order.lines.map(line => requestOfLine.get(allocationOf.get(awardLineOf.get(line.award_line_id)?.allocation_id)?.request_line_id)?.submitted_at));
    finish(cycle, started, latest(bills.map(bill => bill.paidAt)));
  }

  const steps = [approval, sourcing, quoting, award, dispatch, delivery, invoicing, invoiceApproval, payment];
  if (profiles.length) steps.push(onboarding);
  return { steps: [...steps, cycle], cycle };
}

export async function procurementInsightsPage(req) {
  const admin = req.user.role === 'admin';
  const data = await load(await inventoryScope(req));
  const delivered = deliveries(data);
  const invoices = invoiceBalances(data);
  // Supplier onboarding is college-wide, so only Admin sees it.
  const profiles = admin ? await rows(P.ProcurementSupplierProfile, {}) : [];
  const { steps, cycle } = turnaround(data, delivered, invoices, profiles);

  const judged = delivered.filter(order => order.judged);
  const value = (order, pick) => sum(order.lines, line => pick(line) * num(line.unit_rate));
  const orderedValue = sum(judged, order => value(order, line => line.ordered));
  const filledValue = sum(judged, order => value(order, line => Math.min(line.accepted, line.ordered)));

  const awardLineOf = oneBy(data.awardLines, 'id');
  const allocationOf = oneBy(data.allocations, 'id');
  const estimateOf = new Map(data.requestLines.map(line => [line.id, line.estimated_unit_price]));
  const items = new Map();
  for (const line of delivered.flatMap(order => order.lines)) {
    const estimate = num(estimateOf.get(allocationOf.get(awardLineOf.get(line.award_line_id)?.allocation_id)?.request_line_id));
    if (!estimate) continue;
    const item = items.get(line.item_id) || { name: line.item_name, unit: line.unit, quantity: 0, estimate: 0, awarded: 0 };
    item.quantity += line.ordered;
    item.estimate += line.ordered * estimate;
    item.awarded += line.ordered * num(line.unit_rate);
    items.set(line.item_id, item);
  }
  const saved = sum([...items.values()], item => item.estimate - item.awarded);

  const quoted = by(data.quotes, 'round_id');
  const invited = by(data.invitations, 'round_id');
  const closed = data.rounds.filter(round => round.status === 'awarded' || (round.status === 'published' && new Date(round.closes_at) <= new Date()));
  const single = closed.filter(round => new Set((quoted.get(round.id) || []).map(quote => quote.supplier_id)).size === 1);

  const unpaid = invoices.filter(invoice => invoice.status === 'approved' && invoice.balance > 0);
  const age = invoice => daysBetween(invoice.invoice_date, today());
  const ageBand = (label, from, to) => {
    const total = sum(unpaid.filter(invoice => age(invoice) >= from && age(invoice) <= to), invoice => invoice.balance);
    return bar(label, total, money(total));
  };

  const months = lastMonths(6);
  const monthOf = date => day(date).slice(0, 7);
  const suppliers = [...by(delivered.filter(order => order.lines.length), 'supplier_id').values()].map(orders => {
    const done = orders.filter(order => order.judged);
    const ratings = data.receipts.filter(receipt => receipt.rating && orders.some(order => order.id === receipt.order_id)).map(receipt => receipt.rating);
    const rating = average(ratings);
    const refused = data.receiptLines.filter(line => num(line.refused_quantity) > 0 && orders.some(order => order.lines.some(own => own.id === line.order_line_id)));
    return {
      supplier: orders[0].supplier_name,
      orders: orders.length,
      ontime: { text: percent(done.filter(order => order.onTime).length, done.length), sort: done.length ? done.filter(order => order.onTime).length / done.length : -1 },
      fill: percent(sum(done, order => value(order, line => Math.min(line.accepted, line.ordered))), sum(done, order => value(order, line => line.ordered))),
      late: daysCell(average(done.filter(order => order.late > 0).map(order => order.late))),
      refusals: refused.length,
      rating: rating === null ? '—' : rating.toFixed(1),
    };
  });

  const waiting = steps.flatMap(step => step.open.map(item => ({ ...item, step: step.name, waitingOn: step.waitingOn, age: (Date.now() - item.since) / DAY })))
    .sort((a, b) => b.age - a.age).slice(0, 25);

  return {
    metrics: [
      metric('Delivered on time', percent(judged.filter(order => order.onTime).length, judged.length), plural(judged.length, 'order due or received', 'orders due or received')),
      metric('Fill rate by value', percent(filledValue, orderedValue), 'Accepted against ordered'),
      metric(saved < 0 ? 'Over estimate' : 'Saved against estimate', money(Math.abs(saved)), plural(items.size, 'item with an estimate', 'items with an estimate'), saved < 0 ? 'warning' : 'neutral'),
      metric('Single-quote rounds', String(single.length), `Of ${plural(closed.length, 'closed round')}`, single.length ? 'warning' : 'neutral'),
      metric('Unpaid invoices', money(sum(unpaid, invoice => invoice.balance)), plural(unpaid.length, 'approved invoice'), unpaid.length ? 'warning' : 'neutral'),
      metric('Whole cycle', days(average(cycle.done.map(row => row.days))), 'Requirement to final payment'),
    ],
    panels: [
      table('Turnaround by step', [column('step', 'Step'), column('completed', 'Completed', true), column('average', 'Average', true), column('longest', 'Longest', true), column('open', 'Waiting now', true)],
        steps.map(step => ({ step: step.name, completed: step.done.length, average: daysCell(average(step.done.map(row => row.days))),
          longest: daysCell(step.done.length ? Math.max(...step.done.map(row => row.days)) : null), open: step.name === 'Whole cycle' ? '—' : step.open.length })),
        'No procurement activity yet.', { wide: true, search: false }),
      table('Longest waiting now', [column('item', 'Case'), column('step', 'Step'), column('owner', 'Waiting on'), column('age', 'Waiting', true)],
        waiting.map(item => ({ item: person(item.label), step: item.step, owner: item.waitingOn, age: status(days(item.age), item.age > 7 ? 'danger' : item.age > 3 ? 'warning' : 'neutral'),
          // Only Admin can open the underlying procurement records.
          actions: admin && item.to ? [{ label: 'Open', to: item.to }] : [] })),
        'Nothing is waiting.', { wide: true }),
      bars('Average delivery time by month', months.map(month => {
        const value = average(steps[5].done.filter(row => monthOf(row.end) === month.key).map(row => row.days));
        return value === null ? null : bar(month.label, value, days(value));
      }).filter(Boolean), 'No orders completed in the last 6 months.'),
      bars('Unpaid amount by invoice age', unpaid.length ? [ageBand('Up to 30 days', -Infinity, 30), ageBand('31 to 60 days', 31, 60), ageBand('61 to 90 days', 61, 90), ageBand('Over 90 days', 91, Infinity)] : [], 'Every approved invoice is paid.'),
      table('Supplier delivery', [column('supplier', 'Supplier'), column('orders', 'Orders', true), column('ontime', 'On time', true), column('fill', 'Fill rate', true), column('late', 'Average days late', true), column('refusals', 'Refused lines', true), column('rating', 'Rating', true)],
        suppliers, 'No purchase orders yet.', { wide: true }),
      table('Price against estimate', [column('item', 'Item'), column('quantity', 'Ordered', true), column('estimate', 'Estimated', true), column('awarded', 'Awarded', true), column('saved', 'Saved', true)],
        [...items.values()].map(item => ({ item: person(item.name), quantity: `${item.quantity} ${item.unit}`, estimate: amount(item.estimate), awarded: amount(item.awarded), saved: signed(item.estimate - item.awarded) })),
        'No ordered item had an estimated price.', { wide: true }),
      table('Rounds with one quote', [column('round', 'Round'), column('closed', 'Closed'), column('invited', 'Suppliers invited', true)],
        single.map(round => ({ round: person(round.code), closed: dateCell(round.closes_at), invited: (invited.get(round.id) || []).length, actions: admin ? [{ label: 'Open', to: `/procurement/rounds/${round.id}` }] : [] })),
        'Every closed round had more than one quote, or none has closed.', { wide: true }),
    ],
  };
}
