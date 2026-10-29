import React, { useState, useEffect, useRef, useMemo } from 'react';
import { db } from '../../../../firebase';
import { ref, onValue, off } from 'firebase/database';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { GoogleMap, useJsApiLoader, DirectionsRenderer, OverlayView, PolylineF } from '@react-google-maps/api';
import { FiArrowLeft, FiNavigation, FiMapPin, FiCrosshair, FiPhone, FiUser, FiStar, FiShield, FiKey, FiCheckCircle, FiLoader, FiMaximize, FiMinimize, FiClock, FiChevronDown, FiChevronUp } from 'react-icons/fi';
import { bookingService } from '../../../../services/bookingService';
import { paymentService } from '../../../../services/paymentService';
import { configService } from '../../../../services/configService';
import { callBookingParty } from '../../../../services/callMaskingService';
import { toast } from 'react-hot-toast';
import { getCleanSupportPhone } from '../../../../utils/phoneUtils';
import { useAppNotifications } from '../../../../hooks/useAppNotifications';
import LogoLoader from '../../../../components/common/LogoLoader';
import PaymentVerificationModal from '../../components/booking/PaymentVerificationModal';
import { FaRupeeSign } from 'react-icons/fa';
import useOnlinePaymentDisabled from '../../../../hooks/useOnlinePaymentDisabled';


const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

// Zomato-like Premium Map Style (Silver/Clean)
const mapStyles = [
  { "elementType": "geometry", "stylers": [{ "color": "#f5f5f5" }] },
  { "elementType": "labels.icon", "stylers": [{ "visibility": "off" }] },
  { "elementType": "labels.text.fill", "stylers": [{ "color": "#616161" }] },
  { "elementType": "labels.text.stroke", "stylers": [{ "color": "#f5f5f5" }] },
  { "featureType": "administrative.land_parcel", "elementType": "labels.text.fill", "stylers": [{ "color": "#bdbdbd" }] },
  { "featureType": "poi", "elementType": "geometry", "stylers": [{ "color": "#eeeeee" }] },
  { "featureType": "poi", "elementType": "labels.text.fill", "stylers": [{ "color": "#757575" }] },
  { "featureType": "poi.park", "elementType": "geometry", "stylers": [{ "color": "#e5e5e5" }] },
  { "featureType": "road", "elementType": "geometry", "stylers": [{ "color": "#ffffff" }] },
  { "featureType": "road.arterial", "elementType": "labels.text.fill", "stylers": [{ "color": "#757575" }] },
  { "featureType": "road.highway", "elementType": "geometry", "stylers": [{ "color": "#dadada" }] },
  { "featureType": "road.highway", "elementType": "labels.text.fill", "stylers": [{ "color": "#616161" }] },
  { "featureType": "road.local", "elementType": "labels.text.fill", "stylers": [{ "color": "#9e9e9e" }] },
  { "featureType": "transit.line", "elementType": "geometry", "stylers": [{ "color": "#e5e5e5" }] },
  { "featureType": "transit.station", "elementType": "geometry", "stylers": [{ "color": "#eeeeee" }] },
  { "featureType": "water", "elementType": "geometry", "stylers": [{ "color": "#c9c9c9" }] },
  { "featureType": "water", "elementType": "labels.text.fill", "stylers": [{ "color": "#9e9e9e" }] }
];

const defaultCenter = { lat: 20.5937, lng: 78.9629 };
const libraries = ['places', 'geometry'];

const BookingTrack = () => {
  // Accounts that may not pay online (e.g. App Store review login): no Razorpay buttons.
  const onlineDisabled = useOnlinePaymentDisabled();
  const { id } = useParams();
  const navigate = useNavigate();
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [coords, setCoords] = useState(null);
  const [map, setMap] = useState(null);
  const [currentLocation, setCurrentLocation] = useState(null); // Rider Location
  const [directions, setDirections] = useState(null);
  const [distance, setDistance] = useState('');
  const [duration, setDuration] = useState('');
  const [routePath, setRoutePath] = useState([]);
  const [isAutoCenter, setIsAutoCenter] = useState(true);
  const [isNavigationMode, setIsNavigationMode] = useState(false);

  const [paying, setPaying] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [addonCashSelected, setAddonCashSelected] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [sheetTouchStart, setSheetTouchStart] = useState(null);
  const [sheetTouchEnd, setSheetTouchEnd] = useState(null);
  const [isAddressExpanded, setIsAddressExpanded] = useState(false);

  const pendingAddons = useMemo(() => {
    if (!booking) return [];
    if (['work_done', 'completed', 'cancelled', 'rejected', 'no_vendors'].includes(booking?.status?.toLowerCase())) return [];
    if (!booking?.bill?.services) return [];
    if ((booking.finalAmount || 0) <= (booking.totalAmount || 0)) return [];
    return booking.bill.services.filter(s => !s.isOriginal);
  }, [booking]);
  const [supportPhone, setSupportPhone] = useState('');
  const bottomCardRef = useRef(null);

  // Fetch admin support phone number
  useEffect(() => {
    configService.getSettings().then(res => {
      if (res?.settings?.supportPhone) setSupportPhone(res.settings.supportPhone);
    }).catch(() => { });
  }, []);

  // Fit both rider + destination into visible area above the bottom card
  const fitRouteInView = (mapInstance, origin, destination) => {
    if (!mapInstance || !origin || !destination || !window.google) return;
    const bottomCardHeight = bottomCardRef.current?.offsetHeight || 320;
    const bounds = new window.google.maps.LatLngBounds();
    bounds.extend(new window.google.maps.LatLng(origin));
    bounds.extend(new window.google.maps.LatLng(destination));

    // Calculate Lat & Lng span
    const minLat = Math.min(origin.lat, destination.lat);
    const maxLat = Math.max(origin.lat, destination.lat);
    const latSpan = Math.max(Math.abs(maxLat - minLat), 0.005);
    const centerLng = (origin.lng + destination.lng) / 2;

    // Create offset points south and north so the route sits right in the vertical center of the upper visible map area
    const dummyLatSouth = minLat - (latSpan * 1.8);
    const dummyLatNorth = maxLat + (latSpan * 0.5);
    bounds.extend(new window.google.maps.LatLng(dummyLatSouth, centerLng));
    bounds.extend(new window.google.maps.LatLng(dummyLatNorth, centerLng));

    mapInstance.fitBounds(bounds, {
      top: 100,
      right: 50,
      bottom: bottomCardHeight + 30,
      left: 50
    });
  };

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

  const handleOnlinePayment = async () => {
    if (paying || onlineDisabled) return;

    try {
      setPaying(true);
      toast.loading('Creating payment order...');
      const orderResponse = await paymentService.createOrder(booking._id || booking.id, 'online');
      toast.dismiss();

      if (!orderResponse?.success || !orderResponse?.data?.orderId) {
        toast.error(orderResponse?.message || 'Failed to create payment order');
        setPaying(false);
        return;
      }

      const options = {
        key: orderResponse.data.key || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: Math.round(orderResponse.data.amount * 100),
        currency: orderResponse.data.currency || 'INR',
        order_id: orderResponse.data.orderId,
        name: 'Doormeets',
        description: `Payment for ${booking.serviceName || 'service'}`,
        handler: async function (response) {
          toast.loading('Verifying payment...');
          const verifyResponse = await paymentService.verifyPayment({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature
          });
          toast.dismiss();
          if (verifyResponse.success) {
            toast.success('Payment successful!');
            navigate(`/user/booking/${booking._id || booking.id}`);
          } else {
            toast.error('Payment verification failed');
          }
          setPaying(false);
        },
        modal: {
          ondismiss: function () {
            setPaying(false);
          }
        },
        prefill: { name: 'User', contact: '' },
        theme: {
          color: "#0F766E"
        }
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (error) {
      toast.dismiss();
      toast.error(error?.response?.data?.message || 'Failed to process payment');
      setPaying(false);
    }
  };

  const handlePayAtHome = async () => {
    try {
      toast.loading('Confirming request...');
      const response = await paymentService.confirmPayAtHome(booking._id || booking.id);
      toast.dismiss();

      if (response.success) {
        toast.success('Booking confirmed!');
        navigate(`/user/booking/${booking._id || booking.id}`);
      } else {
        toast.error(response.message || 'Failed to confirm booking');
      }
    } catch (error) {
      toast.dismiss();
      toast.error('Failed to process request');
    }
  };

  // Track if initial location was set from socket
  const locationFromSocketRef = useRef(false);

  // Main function to fetch booking data - accessible to all effects
  const refreshBooking = React.useCallback(async (isFirstLoad = false) => {
    try {
      const response = await bookingService.getById(id);
      if (response.success) {
        if (['completed', 'cancelled', 'rejected', 'no_vendors'].includes(response.data?.status?.toLowerCase())) {
          navigate(`/user/booking/${id}`, { replace: true });
          return;
        }
        setBooking(response.data);

        // Geocoding and Initial Location Logic
        // Only run this complex logic on first load or if coords/location are missing
        if (isFirstLoad || !coords) {
          const geocoder = new window.google.maps.Geocoder();
          const bAddr = response.data.address || {};

          // 1. Destination
          if (bAddr.lat && bAddr.lng) {
            setCoords({ lat: parseFloat(bAddr.lat), lng: parseFloat(bAddr.lng) });
          } else {
            const addressStr = typeof bAddr === 'string' ? bAddr : `${bAddr.addressLine1 || ''}, ${bAddr.city || ''}, ${bAddr.state || ''} ${bAddr.pincode || ''}`;
            if (addressStr && addressStr.replaceAll(',', '').trim() && !addressStr.toLowerCase().includes('current location')) {
              geocoder.geocode({ address: addressStr }, (results, status) => {
                if (status === 'OK' && results[0]) {
                  setCoords(results[0].geometry.location.toJSON());
                }
              });
            }
          }

          // 2. Source (Provider Location) - ONLY on first load if no socket location received yet
          if (isFirstLoad && !locationFromSocketRef.current) {
            const provider = response.data.workerId || response.data.assignedTo || response.data.vendorId || {};
            if (provider.location && provider.location.lat && provider.location.lng) {
              setCurrentLocation({ lat: parseFloat(provider.location.lat), lng: parseFloat(provider.location.lng) });
            } else if (response.data.vendorId && provider.address && provider.address.lat && provider.address.lng) {
              // Fallback to vendor address
              setCurrentLocation({ lat: parseFloat(provider.address.lat), lng: parseFloat(provider.address.lng) });
            } else {
              // Reset if no location found to avoid wrong location display
              setCurrentLocation(null);
            }
          }
        }
      }
    } catch (error) {
      // Error fetching booking
    } finally {
      if (isFirstLoad) setLoading(false);
    }
  }, [id, coords]);

  const { isLoaded } = useJsApiLoader({
    id: 'google-map-script',
    googleMapsApiKey: apiKey,
    libraries
  });

  // Initial Load and Polling
  useEffect(() => {
    if (isLoaded) {
      refreshBooking(true);
      const intervalId = setInterval(() => refreshBooking(false), 10000); // Poll every 10s
      return () => clearInterval(intervalId);
    }
  }, [isLoaded, refreshBooking]);

  const socket = useAppNotifications('user');

  // Socket Listener
  useEffect(() => {
    if (socket && id) {
      socket.emit('join_tracking', id);

      const handleLocationUpdate = (data) => {
        if (data.lat && data.lng) {
          // Mark that we've received location from socket - don't let booking refresh override
          locationFromSocketRef.current = true;
          setCurrentLocation({ lat: parseFloat(data.lat), lng: parseFloat(data.lng) });
          // Use heading from socket if available (more accurate)
          if (data.heading !== undefined && data.heading !== null) {
            setHeading(parseFloat(data.heading));
          }
        }
      };

      const handleBookingUpdate = (data) => {
        if (data.bookingId === id || data.relatedId === id || data.data?.bookingId === id) {
          const updateData = data.data || data;
          if (['completed', 'cancelled', 'rejected', 'no_vendors'].includes(updateData?.status?.toLowerCase())) {
            navigate(`/user/booking/${id}`, { replace: true });
            return;
          }
          setBooking(prev => {
            if (!prev) return prev;
            return { ...prev, ...updateData };
          });
          if (data.qrPaymentInitiated) {
            setShowPaymentModal(true);
            toast.success('Professional has initiated payment!');
          } else if (data.customerConfirmationOTP) {
            setShowPaymentModal(true);
            toast.success('Professional has requested payment!');
          }
          refreshBooking(false);
        }
      };

      socket.on('live_location_update', handleLocationUpdate);
      socket.on('booking_updated', handleBookingUpdate);
      socket.on('notification', handleBookingUpdate);

      return () => {
        socket.off('live_location_update', handleLocationUpdate);
        socket.off('booking_updated', handleBookingUpdate);
        socket.off('notification', handleBookingUpdate);
      };
    }
  }, [socket, id]);

  // Firebase Realtime Tracking Listener
  useEffect(() => {
    if (!db || !id) return;

    const trackingRef = ref(db, `trackings/${id}`);

    const unsubscribe = onValue(trackingRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.lat && data.lng) {
        // Firebase is now the primary source for real-time smoothness
        locationFromSocketRef.current = true;
        setCurrentLocation({
          lat: parseFloat(data.lat),
          lng: parseFloat(data.lng)
        });

        if (data.heading !== undefined && data.heading !== null) {
          setHeading(parseFloat(data.heading));
        }
      }
    });

    return () => unsubscribe();
  }, [id]);

  // Animated location for smooth marker movement
  const [animatedLocation, setAnimatedLocation] = useState(null);
  const targetLocationRef = useRef(null);
  const animatedLocationRef = useRef(null);
  const animationFrameRef = useRef(null);

  // Smooth interpolation for marker movement
  useEffect(() => {
    if (!currentLocation) return;

    // Store target location
    targetLocationRef.current = currentLocation;

    // If no animated location yet, set it directly
    if (!animatedLocationRef.current) {
      animatedLocationRef.current = currentLocation;
      setAnimatedLocation(currentLocation);
      return;
    }

    // Animation function using refs to avoid stale closures
    const animateToTarget = () => {
      const target = targetLocationRef.current;
      const current = animatedLocationRef.current;

      if (!target || !current) return;

      // Calculate distance to target
      const latDiff = target.lat - current.lat;
      const lngDiff = target.lng - current.lng;
      const distance = Math.sqrt(latDiff * latDiff + lngDiff * lngDiff);

      // If close enough, snap to target
      if (distance < 0.00001) {
        animatedLocationRef.current = target;
        setAnimatedLocation(target);
        return;
      }

      // Lerp factor - lower = smoother but slower
      const lerpFactor = 0.1;

      const newLat = current.lat + latDiff * lerpFactor;
      const newLng = current.lng + lngDiff * lerpFactor;
      const newLocation = { lat: newLat, lng: newLng };

      animatedLocationRef.current = newLocation;
      setAnimatedLocation(newLocation);

      // Continue animation
      animationFrameRef.current = requestAnimationFrame(animateToTarget);
    };

    // Cancel previous animation
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }

    // Start new animation
    animationFrameRef.current = requestAnimationFrame(animateToTarget);

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [currentLocation]);

  const [heading, setHeading] = useState(0);
  const prevLocationRef = useRef(null);
  const lastRouteOriginRef = useRef(null);

  // Calculate Heading based on movement (Direction Sense)
  useEffect(() => {
    if (isLoaded && currentLocation && window.google) {
      if (prevLocationRef.current) {
        const start = new window.google.maps.LatLng(prevLocationRef.current);
        const end = new window.google.maps.LatLng(currentLocation);
        const distanceMoved = window.google.maps.geometry.spherical.computeDistanceBetween(start, end);

        // Update heading only if movement is significant (> 2 meters) to prevent jitter
        if (distanceMoved > 2) {
          const newHeading = window.google.maps.geometry.spherical.computeHeading(start, end);
          setHeading(newHeading);
        }
      } else if (coords) {
        // Initial heading towards destination
        const start = new window.google.maps.LatLng(currentLocation);
        const end = new window.google.maps.LatLng(coords);
        setHeading(window.google.maps.geometry.spherical.computeHeading(start, end));
      }
      prevLocationRef.current = currentLocation;
    }
  }, [currentLocation, isLoaded, coords]);

  // DISABLED: Auto heading/tilt sync causes map fluctuation
  // The heading is now displayed on the marker only, not on the map itself
  // useEffect(() => {
  //   if (map && currentLocation && heading && isAutoCenter) {
  //     map.setHeading(heading);
  //     map.setTilt(45);
  //   }
  // }, [map, heading, isAutoCenter, currentLocation]);

  // Simulate Rider Location (Since we don't have real rider GPS stream yet for User App)
  // Ideally this would come from a websocket or Firebase subscription
  // Fallback: Set initial position to allow route calculation
  /* 
  // Simulation Removed: Waiting for Real Backend Location Updates
  // Ideally, use a WebSocket or periodic fetch here to update `currentLocation`
  // with the real rider's GPS coordinates.
  */

  // Calculate Route ONCE on initial load only
  const initialBoundsSetRef = useRef(false);
  const directionsCalculatedRef = useRef(false);

  const fullRoutePathRef = useRef([]);

  useEffect(() => {
    // Only calculate directions ONCE when we have all required data
    if (isLoaded && currentLocation && coords && map && !directionsCalculatedRef.current) {
      directionsCalculatedRef.current = true; // Prevent recalculation

      const directionsService = new window.google.maps.DirectionsService();
      directionsService.route(
        {
          origin: currentLocation,
          destination: coords,
          travelMode: window.google.maps.TravelMode.DRIVING,
        },
        (result, status) => {
          if (status === window.google.maps.DirectionsStatus.OK) {
            setDirections(result);
            const leg = result.routes[0].legs[0];
            setDistance(leg.distance.text);
            setDuration(leg.duration.text);

            // Store full path and set initial state
            fullRoutePathRef.current = result.routes[0].overview_path;
            setRoutePath(result.routes[0].overview_path);

            // Fit both rider & destination into the visible area above the bottom card
            fitRouteInView(map, currentLocation, coords);
          }
        }
      );
    }
  }, [isLoaded, coords, map, currentLocation]);

  // Update distance, ETA, and Clear Traveled Path as rider moves
  useEffect(() => {
    if (isLoaded && currentLocation && coords && window.google && directionsCalculatedRef.current) {
      // 1. Calculate straight-line distance & ETA
      const riderPoint = new window.google.maps.LatLng(currentLocation);
      const destPoint = new window.google.maps.LatLng(coords);
      const distanceMeters = window.google.maps.geometry.spherical.computeDistanceBetween(riderPoint, destPoint);

      // Convert to km
      const distanceKm = distanceMeters / 1000;

      // Format distance
      if (distanceKm < 1) {
        setDistance(`${Math.round(distanceMeters)} m`);
      } else {
        setDistance(`${distanceKm.toFixed(1)} km`);
      }

      // Estimate time (assuming average speed of 30 km/h in city)
      const avgSpeedKmh = 30;
      const timeHours = distanceKm / avgSpeedKmh;
      const timeMinutes = Math.round(timeHours * 60);

      if (timeMinutes < 1) {
        setDuration('< 1 min');
      } else if (timeMinutes < 60) {
        setDuration(`${timeMinutes} min`);
      } else {
        const hours = Math.floor(timeMinutes / 60);
        const mins = timeMinutes % 60;
        setDuration(`${hours} hr ${mins} min`);
      }

      // 2. Clear Traveled Path Visualization
      if (fullRoutePathRef.current && fullRoutePathRef.current.length > 0) {
        // Find the closest point on the original path to the current rider location
        let closestIndex = -1;
        let minDist = Infinity;

        // Optimization: Only check a reasonable window if path is huge, but full check is safer for loops
        fullRoutePathRef.current.forEach((p, idx) => {
          const d = window.google.maps.geometry.spherical.computeDistanceBetween(riderPoint, p);
          if (d < minDist) {
            minDist = d;
            closestIndex = idx;
          }
        });

        // If we found a close point, update the path to start from CURRENT location, 
        // then continue from the NEXT point in the original path.
        if (closestIndex !== -1) {
          // We splice the array to remove points "behind"
          // We start drawing from the current rider position explicitly to avoid a gap
          const remaining = fullRoutePathRef.current.slice(closestIndex + 1);
          setRoutePath([currentLocation, ...remaining]);
        }
      }
    }
  }, [currentLocation, coords, isLoaded]);

  const mapOptions = useMemo(() => ({
    disableDefaultUI: true,
    zoomControl: false,
    mapTypeId: 'roadmap',
    gestureHandling: 'greedy',
    rotateControl: true,
    tiltControl: true,
    isFractionalZoomEnabled: true,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
    mapId: '8e0a97af9386fefc',
  }), []);

  // Memoize Map Markers to prevent flickering/blinking
  const destinationMarker = useMemo(() => coords && (
    <OverlayView
      position={coords}
      mapPaneName={OverlayView.OVERLAY_MOUSE_TARGET}
    >
      <div className="relative -translate-x-1/2 -translate-y-[90%] pointer-events-none flex flex-col items-center">
        <FiMapPin className="w-10 h-10 text-red-600 drop-shadow-xl fill-red-600 stroke-white stroke-[1.5px]" />
        <div className="w-3 h-1 bg-black/20 rounded-full blur-[2px] mt-[-2px]"></div>
      </div>
    </OverlayView>
  ), [coords]);

  const riderMarker = useMemo(() => animatedLocation && (
    <OverlayView
      position={animatedLocation}
      mapPaneName={OverlayView.OVERLAY_MOUSE_TARGET}
    >
      <div
        style={{
          position: 'absolute',
          transform: 'translate(-50%, -50%)',
          cursor: 'pointer'
        }}
        className="pointer-events-none"
      >
        <div
          className="relative z-20 w-16 h-16"
          style={{
            transform: `rotate(${heading}deg)`,
            transition: 'transform 0.3s ease-out'
          }}
        >
          <img
            src="/MapRider.png"
            alt="Rider"
            className="w-full h-full object-contain drop-shadow-xl rounded-full"
          />
        </div>
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 bg-teal-500/30 rounded-full animate-ping z-10 pointer-events-none"></div>
        <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 w-12 h-3 bg-black/20 blur-sm rounded-full z-0"></div>
      </div>
    </OverlayView>
  ), [animatedLocation, heading]);

  if (!isLoaded || loading || !booking) return <LogoLoader />;

  // Determine active provider based on priority: Worker -> Assigned -> Vendor
  const provider = booking?.workerId || booking?.assignedTo || booking?.vendorId || {};

  return (
    <div className="h-screen flex flex-col relative bg-white overflow-hidden font-['Inter']">
      {/* Top Floating Header */}
      {/* Top Floating Header - Always Visible */}
      <div className="absolute top-3 left-3 right-3 z-20 flex justify-between items-start pointer-events-none">
        <button
          onClick={() => navigate('/user/my-bookings')}
          className="pointer-events-auto bg-white/90 backdrop-blur-md p-2.5 rounded-full shadow-lg text-gray-700 hover:bg-white transition-all active:scale-95"
        >
          <FiArrowLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Full Screen Stats Card */}
      <AnimatePresence>
        {isFullScreen && (
          <motion.div
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            className="absolute top-6 left-0 right-0 z-10 flex justify-center pointer-events-none"
          >
            <div className="pointer-events-auto bg-white/95 backdrop-blur-xl px-6 py-2.5 rounded-full shadow-2xl flex items-center gap-6 border border-white/20 ring-1 ring-black/5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-teal-50 flex items-center justify-center">
                  <FiMapPin className="w-4 h-4 text-teal-600" />
                </div>
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Remaining</p>
                  <p className="text-sm font-black text-gray-800">{distance}</p>
                </div>
              </div>

              <div className="w-px h-8 bg-gray-100"></div>

              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center">
                  <FiClock className="w-4 h-4 text-orange-500" />
                </div>
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">ETA</p>
                  <p className="text-sm font-black text-gray-800">{duration}</p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 w-full h-full">
        <GoogleMap
          mapContainerStyle={{ width: '100%', height: '100%' }}
          defaultCenter={defaultCenter}
          defaultZoom={14}
          onLoad={map => setMap(map)}
          onDragStart={() => setIsAutoCenter(false)}
          onZoomChanged={() => {
            // Only disable if it's a programmatic zoom check is complicated, 
            // but usually we want to stop auto-centering if user zooms.
            // However, fitBounds triggers zoom changed. So we check user interaction.
          }}
          options={mapOptions}
          onHeadingChanged={() => {
            if (map && isAutoCenter) {
              const h = map.getHeading();
              if (Math.abs(h - heading) > 10) {
                // User manually rotated more than 10 degrees
                setIsAutoCenter(false);
              }
            }
          }}
          onTiltChanged={() => {
            if (map && isAutoCenter) {
              const t = map.getTilt();
              if (t !== 45 && t !== 0) {
                setIsAutoCenter(false);
              }
            }
          }}
        >
          {currentLocation ? (
            <>
              {directions && (
                <>
                  <DirectionsRenderer
                    directions={directions}
                    options={{
                      suppressMarkers: true,
                      suppressPolylines: true
                    }}
                  />
                  <PolylineF
                    path={routePath}
                    options={{
                      strokeColor: "#0F766E",
                      strokeWeight: 8,
                      strokeOpacity: 1,
                      zIndex: 50
                    }}
                  />
                </>
              )}
              {riderMarker}
            </>
          ) : (
            // Fallback when rider location is not yet available
            <OverlayView
              position={coords || defaultCenter}
              mapPaneName={OverlayView.OVERLAY_MOUSE_TARGET}
            >
              <div className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-64 flex flex-col items-center">
                <div className="bg-white/90 backdrop-blur-md px-4 py-3 rounded-2xl shadow-xl border border-teal-100 flex items-center gap-3 animate-bounce-slow">
                  <div className="w-3 h-3 bg-teal-500 rounded-full animate-ping"></div>
                  <span className="text-xs font-bold text-gray-700">Waiting for rider location...</span>
                </div>
              </div>
            </OverlayView>
          )}

          {destinationMarker}
        </GoogleMap>



        {/* Full Screen Toggle */}
        <button
          onClick={() => setIsFullScreen(!isFullScreen)}
          className="absolute top-16 right-3 p-2.5 rounded-full shadow-xl transition-all active:scale-90 z-20 bg-white text-gray-700 hover:bg-gray-50"
          style={{ boxShadow: '0 4px 15px rgba(0,0,0,0.15)' }}
        >
          {isFullScreen ? <FiMinimize className="w-4 h-4" /> : <FiMaximize className="w-4 h-4" />}
        </button>

        {/* Recenter Button */}
        <button
          onClick={() => {
            setIsAutoCenter(true);
            if (map && currentLocation && coords) {
              fitRouteInView(map, currentLocation, coords);
            } else if (map && currentLocation) {
              map.panTo(currentLocation);
              map.setZoom(15);
            }
          }}
          className={`absolute top-28 right-3 p-2.5 rounded-full shadow-xl transition-all active:scale-90 z-20 ${isAutoCenter ? 'bg-teal-600 text-white animate-pulse' : 'bg-white text-gray-700'}`}
          style={{ boxShadow: '0 4px 15px rgba(0,0,0,0.15)' }}
        >
          <FiCrosshair className="w-4 h-4" />
        </button>

        {/* Recenter Button */}

      </div>

      {/* Bottom Status Card - Interactive Bottom Sheet */}
      <div 
        ref={bottomCardRef} 
        className={`absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl shadow-[0_-6px_30px_rgba(0,0,0,0.18)] z-20 px-4 pt-1 pb-6 transition-all duration-300 ${
          isFullScreen ? 'translate-y-full' : ''
        } ${
          isSheetExpanded ? 'max-h-[85vh] overflow-y-auto' : 'max-h-[350px] overflow-hidden'
        }`}
      >
        {/* Interactive Drag Handle Bar */}
        <div 
          onClick={() => setIsSheetExpanded(prev => !prev)}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            setSheetTouchStart(touch.clientY);
          }}
          onTouchMove={(e) => {
            const touch = e.touches[0];
            setSheetTouchEnd(touch.clientY);
          }}
          onTouchEnd={() => {
            if (!sheetTouchStart || !sheetTouchEnd) return;
            const diff = sheetTouchStart - sheetTouchEnd;
            if (diff > 40) {
              setIsSheetExpanded(true);
            } else if (diff < -40) {
              setIsSheetExpanded(false);
            }
            setSheetTouchStart(null);
            setSheetTouchEnd(null);
          }}
          className="w-full py-2 -mt-1 flex flex-col items-center justify-center cursor-pointer group active:scale-95 transition-all select-none"
        >
          <div className="w-10 h-1.5 bg-gray-300 group-hover:bg-gray-400 rounded-full transition-colors"></div>
        </div>

        {/* Status Row */}
        <div className="flex items-center justify-between mb-2">
          <div>
            <p className="text-[10px] font-semibold text-teal-600 flex items-center gap-1">
              <span className="w-1 h-1 rounded-full bg-teal-600 animate-pulse"></span>
              {['visited', 'in_progress'].includes(booking?.status?.toLowerCase())
                ? 'Expert at your location'
                : (duration ? `Arriving in ${duration}` : 'Calculating time...')}
            </p>
            <h2 className="text-base font-black text-gray-900 tracking-tight leading-tight">
              {booking?.status?.toLowerCase() === 'in_progress'
                ? 'Service In Progress'
                : booking?.status?.toLowerCase() === 'visited'
                ? 'Professional Arrived'
                : 'On the way'}
            </h2>
          </div>
          {distance && (
            <div className="text-right">
              <p className="text-[8px] text-gray-400 font-bold uppercase tracking-wider leading-none">Distance</p>
              <p className="text-sm font-bold text-gray-800 leading-tight mt-0.5">{distance}</p>
            </div>
          )}
        </div>

        {/* Address Info - Expandable Location Card */}
        <div 
          onClick={() => setIsAddressExpanded(prev => !prev)}
          className="bg-gray-50 rounded-xl px-3 py-2 border border-gray-100/80 mb-2 cursor-pointer hover:bg-gray-100/80 transition-colors select-none group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-6.5 h-6.5 rounded-full bg-white flex items-center justify-center shadow-xs text-teal-600 border border-gray-100 shrink-0">
                <FiMapPin className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-900 text-[10px] uppercase tracking-wider leading-tight">Your Location</h3>
                {!isAddressExpanded && (
                  <p className="text-xs text-gray-600 font-medium truncate mt-0.5">
                    {(() => {
                      const addr = booking?.address;
                      if (!addr) return 'Loading destination...';
                      if (typeof addr === 'string') return addr;
                      const parts = [
                        addr.houseNo || addr.flatNo || addr.buildingName,
                        addr.addressLine1 || addr.street,
                        addr.addressLine2 || addr.landmark || addr.area,
                        addr.city,
                        addr.state,
                        addr.pincode
                      ].filter(Boolean);
                      return parts.join(', ');
                    })()}
                  </p>
                )}
              </div>
            </div>
            <div className="w-5 h-5 rounded-full bg-white border border-gray-200 flex items-center justify-center text-gray-400 group-hover:text-gray-600 shrink-0">
              {isAddressExpanded ? <FiChevronUp className="w-3.5 h-3.5 text-teal-600" /> : <FiChevronDown className="w-3.5 h-3.5" />}
            </div>
          </div>

          {/* Full Expanded Address View */}
          {isAddressExpanded && (
            <div className="mt-2 pt-2 border-t border-gray-200/60 pl-9 pr-1">
              <p className="text-xs text-gray-700 font-medium leading-relaxed break-words">
                {(() => {
                  const addr = booking?.address;
                  if (!addr) return 'Loading destination...';
                  if (typeof addr === 'string') return addr;
                  const parts = [
                    addr.houseNo || addr.flatNo || addr.buildingName,
                    addr.addressLine1 || addr.street,
                    addr.addressLine2 || addr.landmark || addr.area,
                    addr.city,
                    addr.state,
                    addr.pincode
                  ].filter(Boolean);
                  return parts.join(', ');
                })()}
              </p>
            </div>
          )}
        </div>

        {/* Arrival OTP - Ultra Compact */}
        {(booking?.visitOtp || booking?.arrivalOTP) && !booking?.adminNoOtp && ['confirmed', 'assigned', 'journey_started'].includes(booking?.status?.toLowerCase()) && (
          <div className="mb-2 relative overflow-hidden rounded-lg bg-white border border-gray-100 px-2.5 py-1.5 shadow-xs">
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-6.5 h-6.5 rounded-md bg-teal-50 flex items-center justify-center border border-teal-100 shrink-0">
                  <FiKey className="w-3.5 h-3.5 text-teal-600" />
                </div>
                <div>
                  <p className="text-[8px] font-bold text-gray-400 uppercase tracking-wider leading-none">Start Code</p>
                  <p className="text-base font-black text-teal-600 tracking-[0.15em] leading-none mt-0.5">
                    {booking?.visitOtp || booking?.arrivalOTP}
                  </p>
                </div>
              </div>
              <div className="bg-gray-50 px-1.5 py-0.5 rounded border border-gray-100 flex flex-col items-center justify-center">
                <div className="w-1 h-1 bg-teal-500 rounded-full animate-pulse mb-0.5"></div>
                <p className="text-[7.5px] text-gray-500 font-bold text-center leading-none">Waiting</p>
              </div>
            </div>
          </div>
        )}

        {/* Professional Arrived - Ultra Compact */}
        {booking?.status?.toLowerCase() === 'visited' && !(booking.arrivalOTP || booking.visitOtp) && (
          <div className="mb-2 relative overflow-hidden rounded-lg bg-gradient-to-br from-teal-500 to-emerald-700 px-2.5 py-1.5 shadow-xs flex items-center gap-2">
            <div className="w-6.5 h-6.5 rounded-md bg-white/20 backdrop-blur-sm flex items-center justify-center border border-white/30 shrink-0">
              <FiCheckCircle className="w-3.5 h-3.5 text-white" />
            </div>
            <div>
              <h3 className="text-[10px] font-bold text-white uppercase tracking-wider leading-tight">Professional Arrived</h3>
              <p className="text-[8px] text-teal-50 leading-none">Expert is starting the work now.</p>
            </div>
          </div>
        )}

        {/* Waiting for Vendor to initiate Payment */}
        {!booking?.customerConfirmationOTP && booking?.status?.toLowerCase() === 'work_done' && !booking?.cashCollected && (
          <div className="bg-white rounded-lg px-2.5 py-1.5 shadow-xs border border-teal-100 mb-2 flex items-center gap-2 relative overflow-hidden">
            <div className="w-6.5 h-6.5 rounded-md bg-teal-50 flex items-center justify-center shrink-0 border border-teal-100">
              <FiLoader className="w-3.5 h-3.5 text-teal-600 animate-spin" />
            </div>
            <div className="relative z-10">
              <h3 className="font-bold text-gray-900 text-[10px] leading-tight">Finalizing Bill</h3>
              <p className="text-[8px] text-gray-500 leading-none">Professional is finalizing payment details. Please wait...</p>
            </div>
          </div>
        )}

        {/* Pending Add-on Payment Card - Show before work is done if addons exist */}
        {pendingAddons.length > 0 && (
          <div className="mb-4 relative overflow-hidden rounded-2xl p-5 shadow-lg bg-gradient-to-br from-indigo-500 via-purple-600 to-indigo-700">
            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -translate-y-16 translate-x-16 blur-2xl"></div>
            <div className="relative z-10 flex flex-col items-center">
              <div className="flex items-start gap-3 w-full mb-3">
                <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 shrink-0">
                  <FaRupeeSign className="w-5 h-5 text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-bold text-white/80 uppercase tracking-widest">
                    Extra Add-on Added
                  </p>
                  <p className="text-white text-xs font-medium mb-2">
                    Professional added extra services.
                  </p>

                  <div className="bg-white/10 rounded-lg p-2 mb-2 w-full">
                    {pendingAddons.map((addon, idx) => (
                      <div key={idx} className="flex justify-between text-[11px] text-white/90 font-medium py-0.5">
                        <span className="truncate pr-2 flex-1">{addon.name}</span>
                        <span className="shrink-0">₹{addon.total}</span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm text-white font-black pt-2 mt-2 border-t border-white/20">
                      <span>Total Extra</span>
                      <span>₹{(booking.finalAmount - booking.totalAmount).toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {!addonCashSelected ? (
                <div className="flex gap-2 w-full mt-1">
                  <button
                    onClick={() => {
                      setAddonCashSelected(true);
                      toast.success("You selected Cash. Please hand over the amount to the professional.", { duration: 4000 });
                    }}
                    className="flex-1 py-2.5 bg-white/20 text-white border border-white/30 rounded-xl font-bold text-[11px] shadow-lg active:scale-95 transition-all flex items-center justify-center gap-1.5 hover:bg-white/30"
                  >
                    Pay Cash
                  </button>
                  {!onlineDisabled && (<button
                    onClick={handleOnlinePayment}
                    className="flex-1 py-2.5 bg-white text-indigo-700 rounded-xl font-bold text-[11px] shadow-lg hover:bg-indigo-50 active:scale-95 transition-all flex items-center justify-center gap-1.5"
                  >
                    Pay Online
                  </button>)}
                </div>
              ) : (
                <div className="w-full mt-1 bg-white/20 backdrop-blur-md px-3 py-2.5 rounded-xl border border-white/30 text-center">
                  <p className="text-[11px] font-bold text-white flex items-center justify-center gap-1.5">
                    <FiCheckCircle className="w-3.5 h-3.5" />
                    Cash Payment Noted
                  </p>
                  <p className="text-[9px] text-white/80 mt-0.5">
                    Please hand over ₹{(booking.finalAmount - booking.totalAmount).toFixed(2)} to the professional.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Final Payment Card - Compact */}
        {(booking?.customerConfirmationOTP || booking?.paymentStatus === 'success') && booking?.status?.toLowerCase() === 'work_done' && !booking?.cashCollected && (
          <div
            onClick={() => setShowPaymentModal(true)}
            className={`mb-2 relative overflow-hidden rounded-lg px-2.5 py-2 shadow-sm cursor-pointer active:scale-[0.98] transition-all ${booking?.paymentStatus === 'success'
              ? 'bg-gradient-to-br from-green-500 via-green-600 to-emerald-700'
              : 'bg-gradient-to-br from-orange-500 via-orange-600 to-red-600'
              }`}>
            <div className="relative z-10 flex items-center gap-2">
              <div className="w-6.5 h-6.5 rounded-md bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 shrink-0">
                {booking?.paymentStatus === 'success' ? (
                  <FiCheckCircle className="w-3.5 h-3.5 text-white" />
                ) : (
                  <FaRupeeSign className="w-3.5 h-3.5 text-white" />
                )}
              </div>
              <div>
                <p className="text-[8px] font-bold text-white/80 uppercase tracking-widest leading-none">
                  {booking?.paymentStatus === 'success' ? 'Payment Received' : 'Final Payment'}
                </p>
                <p className="text-white text-[10px] font-medium leading-none mt-0.5">
                  {booking?.paymentStatus === 'success' ? 'Verified Successfully' : `₹${(booking?.finalAmount || 0).toLocaleString()} — Tap to pay`}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Agent Info - Ultra Compact */}
        {(provider?._id || provider?.id) && (
          <div className="bg-gray-50 rounded-lg px-2.5 py-2 flex items-center gap-2 border border-gray-100/80">
            <div className="w-8.5 h-8.5 bg-white rounded-full flex items-center justify-center border border-white shadow-xs overflow-hidden relative shrink-0">
              {(provider.profileImage || provider.profilePhoto) ? (
                <>
                  <img
                    src={toAssetUrl(provider.profileImage || provider.profilePhoto)}
                    alt="Agent"
                    className="w-full h-full object-cover"
                    onError={(e) => { e.target.style.display = 'none'; e.target.parentElement.querySelector('.fallback-icon').style.display = 'block'; }}
                  />
                  <FiUser className="w-4 h-4 text-gray-400 fallback-icon hidden absolute" />
                </>
              ) : (
                <FiUser className="w-4 h-4 text-gray-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-bold text-gray-900 line-clamp-1 text-xs leading-none">
                {provider.name || 'Service Partner'}
              </h3>
              <div className="flex items-center gap-1 text-yellow-500 mt-0.5">
                <FiStar className="w-2.5 h-2.5 fill-current" />
                <span className="text-[10px] font-bold text-gray-700">4.8</span>
                <span className="text-[9px] text-gray-400 font-medium">• Verified</span>
              </div>
            </div>

            {(() => {
              const cleanPhone = (phoneStr) => {
                if (!phoneStr) return '';
                const firstNo = String(phoneStr).split(/[,/;\s]+/)[0].trim();
                return firstNo.replace(/(?!^\+)[^\d]/g, '');
              };
              const currentStatus = (booking?.status || '').toLowerCase().replace(/_/g, ' ').trim();
              const journeyActive = ['journey started', 'journey_started', 'journey', 'visited', 'in progress', 'in_progress', 'work done', 'work_done'].includes(currentStatus);
              // With number masking on, the backend never sends the partner's real number, so the
              // call goes through the masked IVR bridge; with it off, the old direct tel: link is kept.
              if (journeyActive) {
                return (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const result = await callBookingParty(booking._id || booking.id || id);
                        if (result.maskingEnabled) {
                          toast.success(result.message || 'Call initiated. Please answer the incoming IVR call.');
                        } else if (provider.phone) {
                          window.location.href = `tel:${cleanPhone(provider.phone)}`;
                        } else {
                          toast.error('Partner number is not available.');
                        }
                      } catch (error) {
                        toast.error(error?.response?.data?.message || 'Call could not be initiated.');
                      }
                    }}
                    className="w-8 h-8 bg-green-100 text-green-700 rounded-full flex items-center justify-center active:scale-90 transition-transform shadow-xs"
                    title="Call"
                  >
                    <FiPhone className="w-3.5 h-3.5" />
                  </button>
                );
              }
              // Show customer care before journey starts
              const carePhone = getCleanSupportPhone(supportPhone);
              return (
                <a
                  href={`tel:${carePhone}`}
                  className="flex flex-col items-center gap-0.5 w-9.5 h-8 bg-amber-50 text-amber-600 rounded-lg flex items-center justify-center active:scale-90 transition-transform shadow-xs border border-amber-200"
                  title="Customer Care"
                >
                  <FiPhone className="w-3 h-3" />
                  <span className="text-[7.5px] font-bold uppercase tracking-wide leading-none">Care</span>
                </a>
              );
            })()}
          </div>
        )}
      </div>


      <PaymentVerificationModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        booking={booking}
        onPayOnline={handleOnlinePayment}
      />
    </div>
  );
};

export default BookingTrack;
