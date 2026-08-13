import React, { useState, useEffect, useCallback } from 'react';
import { GoogleMap, useJsApiLoader, Marker } from '@react-google-maps/api';

const libraries = ['places', 'geometry'];

const mapContainerStyle = {
  width: '100%',
  height: '300px'
};

const defaultCenter = {
  lat: 28.6139,
  lng: 77.2090
};

const getValidLatLng = (pos) => {
  if (!pos || typeof pos !== 'object') return null;
  const rawLat = pos.lat ?? pos.latitude;
  const rawLng = pos.lng ?? pos.longitude;
  if (rawLat === undefined || rawLat === null || rawLng === undefined || rawLng === null) return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (isNaN(lat) || !isFinite(lat) || isNaN(lng) || !isFinite(lng)) return null;
  return { lat, lng };
};

const GoogleMapPicker = ({ onLocationSelect, initialPosition = null }) => {
  const [map, setMap] = useState(null);
  const validInitial = getValidLatLng(initialPosition);
  const [marker, setMarker] = useState(validInitial || defaultCenter);
  const [loading, setLoading] = useState(false);

  const { isLoaded, loadError } = useJsApiLoader({
    id: 'google-map-script',
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
    libraries
  });

  // Update marker when initialPosition changes
  useEffect(() => {
    const validPos = getValidLatLng(initialPosition);
    if (validPos) {
      setMarker(validPos);
      if (map) {
        map.panTo(validPos);
        map.setZoom(15);
      }
    }
  }, [initialPosition, map]);


  // Reverse geocode to get address from coordinates
  async function reverseGeocode(position) {
    const validPos = getValidLatLng(position);
    if (!window.google || !validPos) return;

    setLoading(true);
    const geocoder = new window.google.maps.Geocoder();

    geocoder.geocode({ location: validPos }, (results, status) => {
      setLoading(false);
      if (status === 'OK' && results[0]) {
        if (onLocationSelect) {
          onLocationSelect({
            lat: validPos.lat,
            lng: validPos.lng,
            address: results[0].formatted_address
          });
        }
      }
    });
  }

  // Get user's current location on mount
  useEffect(() => {
    const validPos = getValidLatLng(initialPosition);
    if (!validPos && navigator.geolocation && isLoaded) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const newPos = getValidLatLng({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude
          });
          if (newPos) {
            setMarker(newPos);
            if (map) {
              map.panTo(newPos);
            }
            reverseGeocode(newPos);
          }
        },
        (error) => {
          console.error('Error getting location:', error);
        }
      );
    }
  }, [isLoaded, map, initialPosition]);

  // Handle map click
  const onMapClick = useCallback((e) => {
    if (!e || !e.latLng) return;
    const newPos = getValidLatLng({
      lat: e.latLng.lat(),
      lng: e.latLng.lng()
    });
    if (newPos) {
      setMarker(newPos);
      reverseGeocode(newPos);
    }
  }, []);

  // Handle current location button
  const handleCurrentLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const newPos = getValidLatLng({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude
          });
          if (newPos) {
            setMarker(newPos);
            if (map) {
              map.panTo(newPos);
              map.setZoom(15);
            }
            reverseGeocode(newPos);
          }
        },
        (error) => {
          console.error('Error getting location:', error);
          alert('Unable to get your current location. Please select manually on the map.');
        }
      );
    }
  };

  if (loadError) {
    return <div className="h-64 bg-gray-200 flex items-center justify-center">
      <p className="text-red-600">Error loading Google Maps</p>
    </div>;
  }

  if (!isLoaded) {
    return <div className="h-64 bg-gray-200 flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
    </div>;
  }

  const currentCenter = getValidLatLng(marker) || defaultCenter;
  const currentMarkerPosition = getValidLatLng(marker);

  return (
    <div className="w-full">
      <div className="relative bg-gray-200">
        <GoogleMap
          mapContainerStyle={mapContainerStyle}
          center={currentCenter}
          zoom={15}
          onClick={onMapClick}
          onLoad={setMap}
          options={{
            streetViewControl: false,
            mapTypeControl: false,
            fullscreenControl: false,
            gestureHandling: 'greedy',
            rotateControl: false
          }}
        >
          {currentMarkerPosition && <Marker position={currentMarkerPosition} />}
        </GoogleMap>

        {/* Pin Instruction Overlay */}
        <div className="absolute top-4 left-1/2 transform -translate-x-1/2 bg-black/80 text-white px-4 py-2 rounded-lg text-sm z-10">
          {loading ? 'Fetching address...' : 'Click on map to set your location'}
        </div>

        {/* Locate Me Button */}
        <button
          onClick={handleCurrentLocation}
          className="absolute bottom-4 right-4 w-10 h-10 bg-white rounded-full shadow-lg flex items-center justify-center hover:bg-gray-50 transition-colors z-10"
        >
          <div className="w-6 h-6 border-2 border-gray-600 rounded-full flex items-center justify-center">
            <div className="w-2 h-2 bg-gray-600 rounded-full"></div>
          </div>
        </button>
      </div>
    </div>
  );
};

export default GoogleMapPicker;
