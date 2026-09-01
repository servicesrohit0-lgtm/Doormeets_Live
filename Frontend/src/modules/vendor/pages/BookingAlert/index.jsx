import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { acceptBooking, rejectBooking } from '../../services/bookingService';
import { getWorkers } from '../../services/workerService';
import BookingAlertModal from '../../components/bookings/BookingAlertModal';
import { toast } from 'react-hot-toast';
import { useSocket } from '../../../../context/SocketContext'; // Import socket context

const BookingAlert = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const socket = useSocket(); // Use shared socket
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);

  const [maxSearchTime, setMaxSearchTime] = useState(5);
  // Same reasoning as GlobalBookingAlert.jsx's popup: "Assign" only makes sense when the vendor
  // has an active worker to assign the job TO. This is the standalone full-page version of that
  // same popup (reached via notification tap / direct navigation to /vendor/booking-alert/:id)
  // and was never given the same gate, so a vendor with zero workers still saw an Assign button
  // here even after the popup version was fixed.
  const [hasActiveWorkers, setHasActiveWorkers] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getWorkers();
        const list = res?.workers || res?.data || (Array.isArray(res) ? res : []);
        const activeCount = Array.isArray(list) ? list.filter((w) => w.isActive !== false).length : 0;
        if (!cancelled) setHasActiveWorkers(activeCount > 0);
      } catch {
        if (!cancelled) setHasActiveWorkers(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const loadBooking = async () => {
      try {
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        let foundBooking = pendingJobs.find(job => String(job.id || job._id) === String(id));

        if (!foundBooking) {
          // If not found in any local lists, it's likely already processed
          // Redirect to dashboard instead of showing fallback alert
          navigate('/vendor/dashboard', { replace: true });
          return;
        }
        setBooking(foundBooking);

        // Also fetch config for accurate timer
        const { vendorDashboardService } = await import('../../services/dashboardService');
        const response = await vendorDashboardService.getDashboardStats();
        if (response.success && response.data.config) {
          setMaxSearchTime(response.data.config.maxSearchTime || 5);
        }
      } catch (error) {
        console.error('Error loading booking:', error);
        navigate('/vendor/dashboard', { replace: true });
      } finally {
        setLoading(false);
      }
    };

    loadBooking();
  }, [id, navigate]);

  // Listen for booking_taken event specifically for this booking
  useEffect(() => {
    if (!socket) return;

    const handleBookingTaken = (data) => {
      if (String(data.bookingId) === String(id)) {
        toast.error('This booking was just accepted by another vendor.', { icon: '⚡' });
        navigate('/vendor/dashboard', { replace: true }); // Close modal immediately
      }
    };

    socket.on('booking_taken', handleBookingTaken);

    return () => {
      socket.off('booking_taken', handleBookingTaken);
    };
  }, [socket, id, navigate]);

  const handleSelfAssign = async (bookingId, price, note) => {
    try {
      const isBidding = booking.status?.toLowerCase() === 'bidding';
      
      if (isBidding) {
        if (!price) {
          toast.error('Please enter your price quote');
          return;
        }
        const { submitBid } = await import('../../services/bookingService');
        await submitBid(id, price, note);
        toast.success('Your quote has been submitted!');
      } else {
        await acceptBooking(id);
        toast.success('Booking accepted successfully!');
      }

      // Update local storage states
      const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
      const updatedPending = pendingJobs.filter(job => String(job.id || job._id) !== String(id));
      localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));

      window.dispatchEvent(new Event('vendorJobsUpdated'));
      navigate(`/vendor/booking/${id}`, { replace: true });
    } catch (error) {
      console.error('Error accepting:', error);
      toast.error(error.response?.data?.message || 'Failed to process request.');
      // Server confirms someone else already got it — this page's Accept/Assign buttons can
      // never succeed for it now, so leave rather than sit on a dead-end screen.
      if (error.response?.data?.code === 'BOOKING_ALREADY_TAKEN' || error.response?.status === 409) {
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updatedPending = pendingJobs.filter(job => String(job.id || job._id) !== String(id));
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        navigate('/vendor/dashboard', { replace: true });
      }
    }
  };

  const handleReject = async () => {
    try {
      await rejectBooking(id, 'Vendor rejected');

      const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
      const updated = pendingJobs.filter(job => job.id !== id);
      localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

      window.dispatchEvent(new Event('vendorJobsUpdated'));
      navigate('/vendor/dashboard', { replace: true });
    } catch (error) {
      console.error('Error rejecting:', error);
      navigate('/vendor/dashboard', { replace: true });
    }
  };

  const handleAssign = async () => {
    try {
      await acceptBooking(id);

      // Update local storage states
      const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
      const updatedPending = pendingJobs.filter(job => job.id !== id);
      localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));

      window.dispatchEvent(new Event('vendorJobsUpdated'));
      toast.success('Booking accepted! Redirecting to assign...');
      navigate(`/vendor/booking/${id}/assign-worker`, { replace: true });
    } catch (error) {
      console.error('Error accepting:', error);
      toast.error(error.response?.data?.message || 'Failed to accept booking.');
      navigate('/vendor/dashboard', { replace: true });
    }
  };

  if (loading) return null;

  return (
    <BookingAlertModal
      isOpen={true}
      booking={booking}
      onAccept={handleSelfAssign}
      onAssign={!hasActiveWorkers ? undefined : handleAssign}
      onReject={handleReject}
      onMinimize={() => navigate('/vendor/dashboard', { replace: true })}
      maxSearchTimeMins={maxSearchTime}
    />
  );
};

export default BookingAlert;



