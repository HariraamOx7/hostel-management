export const PROCUREMENT_EVENTS = [
  {
    "module": "inventory",
    "eventType": "ITEM_CREATED",
    "label": "New Item Created",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "inventory",
    "eventType": "STOCK_INWARD_COMPLETED",
    "label": "Stock Inward Completed",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "inventory",
    "eventType": "STOCK_ADJUSTMENT_COMPLETED",
    "label": "Stock Adjustment Completed",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "inventory",
    "eventType": "LOW_STOCK_DETECTED",
    "label": "Low Stock Detected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "inventory",
    "eventType": "OUT_OF_STOCK_DETECTED",
    "label": "Out-of-Stock Detected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "stores",
    "eventType": "STORE_CREATED",
    "label": "Store Created",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "stores",
    "eventType": "STORE_UPDATED",
    "label": "Store Updated",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "stores",
    "eventType": "STORE_ACTIVATED",
    "label": "Store Activated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "stores",
    "eventType": "STORE_DEACTIVATED",
    "label": "Store Deactivated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "suppliers",
    "eventType": "SUPPLIER_REGISTERED",
    "label": "Supplier Registered",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "suppliers",
    "eventType": "SUPPLIER_ACTIVATED",
    "label": "Supplier Activated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "suppliers",
    "eventType": "SUPPLIER_DEACTIVATED",
    "label": "Supplier Deactivated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "suppliers",
    "eventType": "SUPPLIER_PROFILE_UPDATED",
    "label": "Supplier Profile Updated",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "suppliers",
    "eventType": "SUPPLIER_RATING_UPDATED",
    "label": "Supplier Rating Updated",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_CREATED",
    "label": "Requirement Created",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_SUBMITTED",
    "label": "Requirement Submitted",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_PENDING_APPROVAL",
    "label": "Requirement Pending Approval",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_APPROVED",
    "label": "Requirement Approved",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_REJECTED",
    "label": "Requirement Rejected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_RETURNED",
    "label": "Requirement Returned for Modification",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "REQUIREMENT_UPDATED",
    "label": "Requirement Updated",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "PERIOD_CREATED",
    "label": "Requirement Period Created",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "PERIOD_OPENED",
    "label": "Requirement Period Opened",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "reminders",
    "eventType": "PERIOD_CLOSING_SOON",
    "label": "Requirement Period Closing Soon",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "requirements",
    "eventType": "PERIOD_CLOSED",
    "label": "Requirement Period Closed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "quotations",
    "eventType": "QUOTATION_REQUESTED",
    "label": "Quotation Requested",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "quotations",
    "eventType": "QUOTATION_SUBMITTED",
    "label": "Quotation Submitted",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "quotations",
    "eventType": "QUOTATION_RECEIVED",
    "label": "Quotation Received",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "quotations",
    "eventType": "QUOTATION_SELECTED",
    "label": "Quotation Selected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "quotations",
    "eventType": "QUOTATION_REJECTED",
    "label": "Quotation Rejected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_CREATED",
    "label": "Purchase Order Created",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_APPROVED",
    "label": "Purchase Order Approved",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_REJECTED",
    "label": "Purchase Order Rejected",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_UPDATED",
    "label": "Purchase Order Updated",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_DISPATCHED",
    "label": "Purchase Order Dispatched",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_DISPATCH_REMINDER",
    "label": "Order Dispatch Reminder",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "purchases",
    "eventType": "GOODS_RECEIPT_CONFIRMED",
    "label": "Goods Receipt Confirmed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_PARTIALLY_RECEIVED",
    "label": "Order Partially Received",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_DELAYED",
    "label": "Order Delayed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_COMPLETED",
    "label": "Purchase Order Completed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "purchases",
    "eventType": "PO_CANCELLED",
    "label": "Purchase Order Cancelled",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "invoices",
    "eventType": "INVOICE_GENERATED",
    "label": "Invoice Generated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "invoices",
    "eventType": "GST_INVOICE_SUMMARY",
    "label": "GST & Invoice Summary",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "invoices",
    "eventType": "INVOICE_FAILED",
    "label": "Invoice Generation Failed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_INITIATED",
    "label": "Payment Initiated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_RECORDED",
    "label": "Payment Recorded",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_PENDING",
    "label": "Payment Pending",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_DELAYED",
    "label": "Payment Delayed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_COMPLETED",
    "label": "Payment Completed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_FAILED",
    "label": "Payment Failed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": true
    }
  },
  {
    "module": "users",
    "eventType": "ACCOUNT_CREATED",
    "label": "New Account Created",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "users",
    "eventType": "ACCOUNT_ACTIVATED",
    "label": "Account Activated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "users",
    "eventType": "ACCOUNT_DEACTIVATED",
    "label": "Account Deactivated",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "users",
    "eventType": "PASSWORD_CHANGED",
    "label": "Password Changed",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "system",
    "eventType": "SYSTEM_ERROR_ALERT",
    "label": "Critical System Error Alert",
    "defaultChannels": {
      "inApp": true,
      "email": true,
      "sms": false
    }
  },
  {
    "module": "reminders",
    "eventType": "QUOTATION_CLOSING_SOON",
    "label": "Quotation deadline approaching",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "invoices",
    "eventType": "INVOICE_APPROVED",
    "label": "Invoice approved",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "invoices",
    "eventType": "INVOICE_HELD",
    "label": "Invoice held",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "invoices",
    "eventType": "INVOICE_VOIDED",
    "label": "Invoice voided",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "PAYMENT_REVERSED",
    "label": "Payment reversed",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "CREDIT_RECORDED",
    "label": "Supplier credit recorded",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  },
  {
    "module": "payments",
    "eventType": "REFUND_RECORDED",
    "label": "Supplier refund recorded",
    "defaultChannels": {
      "inApp": true,
      "email": false,
      "sms": false
    }
  }
];
