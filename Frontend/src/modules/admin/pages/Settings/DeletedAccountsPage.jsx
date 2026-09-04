import React from 'react';
import { motion } from 'framer-motion';
import { FiTrash2 } from 'react-icons/fi';
import DeletedAccountsDashboard from '../DeletedAccounts';

// Relocated out of the Settings page's card-grid (was activeView === 'deleted') into its own
// sidebar entry — see adminMenu.json ("Deleted Accounts", SYSTEM MANAGEMENT). Same component,
// same behavior; only a small page header was added since this page no longer inherits one from
// a parent breadcrumb.
const DeletedAccountsPage = () => (
  <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
    <div className="flex items-center gap-3">
      <div className="p-2 bg-red-100 rounded-lg">
        <FiTrash2 className="w-5 h-5 text-red-600" />
      </div>
      <div>
        <h1 className="text-lg font-bold text-gray-800">Deleted Accounts</h1>
        <p className="text-sm text-gray-500">View deleted Users, Vendors, Workers, and Shop Owners and inspect their history</p>
      </div>
    </div>
    <DeletedAccountsDashboard />
  </motion.div>
);

export default DeletedAccountsPage;
