import React from 'react';
import VendorBookingDetails from '../../../vendor/pages/BookingDetails';

/**
 * Admin manage — view booking details and add services only (no vendor workflow actions).
 */
export default function AdminBookingManage() {
  return <VendorBookingDetails adminMode adminServicesOnly />;
}
