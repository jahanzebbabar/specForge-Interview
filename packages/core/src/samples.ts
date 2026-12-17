// Reviewed sample projects (the safe demo path and test fixtures).
import type { Settings } from './types.js';

export interface Sample { key: string; label: string; idea: string; settings: Settings; model: unknown }

export const SAMPLES: Sample[] = [
  {
    key: 'rentdesk',
    label: 'Property management',
    idea: 'RentDesk: a property-management platform. A management company signs up, adds its buildings and units, and its staff (property managers and maintenance technicians) run them. Tenants sign leases, pay rent invoices online and raise maintenance requests. Managers approve requests, assign them to technicians and mark invoices paid when rent arrives. Owners of the company see reports across all their buildings. Leases can be shared with a guarantor by link.',
    settings: { accessModel: 'ReBAC', methodology: 'agile', tenancy: 'multi', level: 2 },
    model: {
      appName: 'RentDesk', tenant: { name: 'Company' },
      roles: [
        { name: 'Company Owner', kind: 'admin', description: 'Signs the company up; full control of its data.' },
        { name: 'Property Manager', kind: 'staff', description: 'Runs buildings, leases and billing.' },
        { name: 'Technician', kind: 'staff', description: 'Works maintenance requests assigned to them.' },
        { name: 'Tenant', kind: 'external', description: 'Rents a unit under a lease.' }
      ],
      entities: [
        { name: 'Building', parent: null, fields: [{ name: 'address' }, { name: 'manager_id', protected: true }, { name: 'purchase_price', sensitive: true }] },
        { name: 'Unit', parent: 'Building', fields: [{ name: 'number' }, { name: 'rent_amount', protected: true }, { name: 'status', protected: true }] },
        { name: 'Lease', parent: 'Unit', ownedBy: 'Tenant', shareable: true, hasStatus: true, fields: [{ name: 'start_date' }, { name: 'rent_amount', protected: true }, { name: 'tenant_id', protected: true }, { name: 'tenant_ssn', sensitive: true }, { name: 'status', protected: true }], actions: ['sign', 'terminate'] },
        { name: 'Invoice', parent: 'Lease', ownedBy: 'Tenant', hasStatus: true, fields: [{ name: 'amount', protected: true }, { name: 'due_date' }, { name: 'status', protected: true }, { name: 'internal_notes', sensitive: true }], actions: ['pay', 'mark_paid', 'refund'] },
        { name: 'Maintenance Request', parent: 'Unit', ownedBy: 'Tenant', hasStatus: true, fields: [{ name: 'description' }, { name: 'assignee_id', protected: true }, { name: 'status', protected: true }, { name: 'cost', sensitive: true }], actions: ['approve', 'assign'] }
      ]
    }
  },
  {
    key: 'agency',
    label: 'Agency client portal',
    idea: 'A client portal for design agencies. An agency owner invites team members and clients. Team members create projects for clients, upload files for review and send invoices. Clients see only their own projects, approve or request changes on files, and pay invoices. Projects can be shared by link with a client\'s stakeholders. The owner sees revenue reports.',
    settings: { accessModel: 'RBAC', methodology: 'waterfall', tenancy: 'multi', level: 2 },
    model: {
      appName: 'Agency Portal', tenant: { name: 'Agency' },
      roles: [
        { name: 'Agency Owner', kind: 'admin', description: 'Owns the agency workspace.' },
        { name: 'Team Member', kind: 'staff', description: 'Designer or account manager.' },
        { name: 'Client', kind: 'external', description: 'Customer of the agency.' }
      ],
      entities: [
        { name: 'Project', ownedBy: 'Client', shareable: true, hasStatus: true, fields: [{ name: 'title' }, { name: 'client_id', protected: true }, { name: 'budget', sensitive: true }, { name: 'status', protected: true }], actions: ['transfer', 'export'] },
        { name: 'File', parent: 'Project', ownedBy: 'Client', fields: [{ name: 'name' }, { name: 'version' }, { name: 'approval', protected: true }], actions: ['approve'] },
        { name: 'Invoice', parent: 'Project', ownedBy: 'Client', hasStatus: true, fields: [{ name: 'total', protected: true }, { name: 'status', protected: true }, { name: 'discount', protected: true }, { name: 'margin', sensitive: true }], actions: ['pay', 'mark_paid'] },
        { name: 'Message', parent: 'Project', fields: [{ name: 'body' }, { name: 'author_id', protected: true }] }
      ]
    }
  },
  {
    key: 'clinic',
    label: 'Clinic booking',
    idea: 'An appointment system for small clinics. Receptionists manage the calendar, doctors see their own appointments and write visit notes and prescriptions, and patients book, reschedule or cancel their own appointments online. The clinic administrator manages staff accounts.',
    settings: { accessModel: 'ABAC', methodology: 'lean', tenancy: 'multi', level: 1 },
    model: {
      appName: 'Clinic Booking', tenant: { name: 'Clinic' },
      roles: [
        { name: 'Clinic Admin', kind: 'admin' },
        { name: 'Receptionist', kind: 'staff' },
        { name: 'Doctor', kind: 'staff' },
        { name: 'Patient', kind: 'external' }
      ],
      entities: [
        { name: 'Appointment', ownedBy: 'Patient', hasStatus: true, fields: [{ name: 'time' }, { name: 'doctor_id', protected: true }, { name: 'status', protected: true }], actions: ['cancel'] },
        { name: 'Visit Note', parent: 'Appointment', fields: [{ name: 'diagnosis', sensitive: true }, { name: 'author_id', protected: true }] },
        { name: 'Prescription', parent: 'Visit Note', ownedBy: 'Patient', hasStatus: true, fields: [{ name: 'drug', sensitive: true }, { name: 'dosage', sensitive: true }, { name: 'status', protected: true }], actions: ['sign'] }
      ]
    }
  }
];
