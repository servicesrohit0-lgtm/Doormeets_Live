import React, { useState, useEffect } from 'react';
import { FiArrowLeft, FiX, FiSearch, FiMapPin, FiHome, FiBriefcase, FiBookmark } from 'react-icons/fi';
import { Autocomplete, useJsApiLoader } from '@react-google-maps/api';
import { themeColors } from '../../../../../theme';
import LocationPicker from './LocationPicker';
import { addressHelper } from '../../../../../utils/addressHelper';
import { biasAutocomplete, savedSearchCenter } from '../../../../../utils/placesBias';

const libraries = ['places', 'geometry'];

const AddressSelectionModal = ({ isOpen, onClose, address = '', houseNumber = '', onHouseNumberChange, onSave }) => {
  const [isClosing, setIsClosing] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [mapAddress, setMapAddress] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [autocomplete, setAutocomplete] = useState(null);

  // Suggest the streets around the customer before anything else in the country.
  useEffect(() => {
    const center = (selectedLocation?.lat && selectedLocation?.lng)
      ? { lat: selectedLocation.lat, lng: selectedLocation.lng }
      : savedSearchCenter();
    biasAutocomplete(autocomplete, center);
  }, [autocomplete, selectedLocation]);

  const { isLoaded } = useJsApiLoader({
    id: 'google-map-script',
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
    libraries
  });

  const [savedAddresses, setSavedAddresses] = useState([]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';

      setSavedAddresses(addressHelper.getCached());
    } else {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
      setIsClosing(false);
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.width = '';
    };
  }, [isOpen]);

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 200);
  };

  const handleLocationSelect = (location) => {
    setSelectedLocation(location);
    setMapAddress(location.address);
    setSearchQuery(location.address);
  };

  const onPlaceChanged = () => {
    if (autocomplete !== null) {
      const place = autocomplete.getPlace();
      if (place.geometry) {
        const location = {
          lat: place.geometry.location.lat(),
          lng: place.geometry.location.lng(),
          address: place.formatted_address,
          components: place.address_components || []
        };
        setSelectedLocation(location);
        setMapAddress(place.formatted_address);
        setSearchQuery(place.formatted_address);
      }
    }
  };

  const onAutocompleteLoad = (autocompleteInstance) => {
    setAutocomplete(autocompleteInstance);
  };

  if (!isOpen && !isClosing) return null;

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 z-50 transition-opacity ${isClosing ? 'opacity-0' : 'opacity-100'}`}
        onClick={handleClose}
      />
      <div className="fixed bottom-0 left-0 right-0 md:inset-0 md:flex md:items-center md:justify-center z-50 pointer-events-none">
        <div
          className={`shadow-xl ${isClosing ? 'animate-slide-down' : 'animate-slide-up'} w-full md:max-w-xl lg:max-w-2xl rounded-t-2xl md:rounded-2xl pointer-events-auto border transition-all`}
          style={{
            backgroundColor: 'var(--card-bg)',
            borderColor: 'var(--border)',
            height: '85vh',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="sticky top-0 border-b px-4 py-3 z-20 shrink-0 flex items-center justify-between" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-3">
              <button onClick={handleClose} className="p-1 rounded-full transition-colors" style={{ color: 'var(--text-primary)' }}>
                <FiArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Confirm Location</h1>
            </div>
            <button onClick={handleClose} className="p-2 rounded-full transition-colors" style={{ color: 'var(--text-primary)' }}>
              <FiX className="w-5 h-5" />
            </button>
          </div>

          {/* Unified Scrollable Body */}
          <div
            className="p-4 space-y-4 overflow-y-auto flex-1 pb-48"
            style={{
              WebkitOverflowScrolling: 'touch',
              overscrollBehavior: 'contain'
            }}
          >
            {/* Info Card - Styled with Crisp Category Card Sharpness */}
            <div className="rounded-xl p-3 border transition-all" style={{ backgroundColor: 'rgba(179, 58, 53, 0.08)', borderColor: 'rgba(179, 58, 53, 0.25)' }}>
              <div className="flex items-start gap-3">
                <FiMapPin className="w-5 h-5 mt-0.5 flex-shrink-0 text-[#B33A35]" />
                <div>
                  <h3 className="font-semibold mb-0.5 text-sm text-[#B33A35]">Set Delivery Location</h3>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Place the pin accurately on the map to help the professional find you easily.
                  </p>
                </div>
              </div>
            </div>

            {/* Map Section */}
            <div>
              <div className="rounded-xl overflow-hidden shadow-sm border" style={{ borderColor: 'var(--border)' }}>
                <LocationPicker
                  onLocationSelect={handleLocationSelect}
                  initialPosition={selectedLocation}
                />
              </div>
              {mapAddress && (
                <p className="mt-2 text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-zinc-800 p-2.5 rounded-xl border border-gray-100 dark:border-zinc-700">
                  📍 <span className="font-bold text-gray-800 dark:text-gray-100">{mapAddress}</span>
                </p>
              )}
            </div>

            {/* Address Search */}
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest mb-1.5 ml-1" style={{ color: 'var(--text-muted)' }}>
                Pinpoint your Address
              </label>
              {isLoaded ? (
                <Autocomplete
                  onLoad={onAutocompleteLoad}
                  onPlaceChanged={onPlaceChanged}
                  options={{
                    componentRestrictions: { country: 'in' },
                    fields: ['formatted_address', 'geometry', 'name', 'address_components']
                  }}
                >
                  <div className="relative">
                    <FiSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4 z-10" />
                    <input
                      type="text"
                      placeholder="Search for area, street name..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onFocus={(e) => {
                        setTimeout(() => {
                          e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 300);
                      }}
                      className="w-full pl-9 pr-10 py-3 border rounded-xl text-sm focus:ring-1 focus:ring-primary-500 transition-all font-medium"
                      style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-200 transition-all"
                      >
                        <FiX className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </Autocomplete>
              ) : (
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Loading Maps..."
                    disabled
                    className="w-full pl-4 py-3 rounded-xl text-sm"
                    style={{ backgroundColor: 'var(--background)', color: 'var(--text-muted)' }}
                  />
                </div>
              )}
            </div>

            {/* Saved Addresses List */}
            {savedAddresses.length > 0 && (
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest mb-2.5 ml-1" style={{ color: 'var(--text-muted)' }}>
                  Choose from Saved Addresses
                </label>
                <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                  {savedAddresses.map((addr) => (
                    <div
                      key={addr._id || addr.id}
                      onClick={() => {
                        const selectedLoc = {
                          lat: addr.lat,
                          lng: addr.lng,
                          address: addr.addressLine1,
                          components: [],
                          type: addr.type,
                          city: addr.city,
                          state: addr.state,
                          pincode: addr.pincode
                        };
                        setSelectedLocation(selectedLoc);
                        setMapAddress(addr.addressLine1);
                        setSearchQuery(addr.addressLine1);
                        if (onHouseNumberChange) {
                          onHouseNumberChange(addr.addressLine2 || '');
                        }
                        // Click auto-saves and triggers flow
                        onSave(addr.addressLine2 || '', selectedLoc);
                      }}
                      className="flex items-start gap-3 p-3 rounded-xl border hover:border-teal-500/50 hover:bg-teal-50/5 active:scale-[0.99] transition-all cursor-pointer text-left"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--background)' }}
                    >
                      <div className="w-8 h-8 rounded-full bg-teal-50 flex items-center justify-center shrink-0 mt-0.5" style={{ backgroundColor: 'rgba(0, 166, 166, 0.05)' }}>
                        {addr.type === 'work' ? (
                          <FiBriefcase className="w-4 h-4 text-teal-600" style={{ color: themeColors.button }} />
                        ) : addr.type === 'other' ? (
                          <FiBookmark className="w-4 h-4 text-teal-600" style={{ color: themeColors.button }} />
                        ) : (
                          <FiHome className="w-4 h-4 text-teal-600" style={{ color: themeColors.button }} />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded text-teal-700 bg-teal-50" style={{ color: themeColors.button, backgroundColor: 'rgba(0, 166, 166, 0.05)' }}>
                            {addr.type || 'Home'}
                          </span>
                          {addr.isDefault && (
                            <span className="text-[9px] font-bold uppercase text-green-700 bg-green-50 px-1 py-0.5 rounded">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {addr.addressLine2 ? `${addr.addressLine2}, ` : ''}{addr.addressLine1}
                        </p>
                        <p className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                          {addr.city}, {addr.state} - {addr.pincode}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* House/Flat Number - NEW */}
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest mb-1.5 ml-1" style={{ color: 'var(--text-muted)' }}>
                House / Flat / Office No. (Optional)
              </label>
              <div className="relative">
                <FiHome className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4 z-10" />
                <input
                  type="text"
                  placeholder="e.g. Flat 101, Doormeets Tower"
                  value={houseNumber}
                  onChange={(e) => onHouseNumberChange(e.target.value)}
                  onFocus={(e) => {
                    setTimeout(() => {
                      e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 300);
                  }}
                  className="w-full pl-9 pr-4 py-3 border rounded-xl text-sm focus:ring-1 focus:ring-primary-500 transition-all font-medium"
                  style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                />
              </div>
            </div>

            {/* Save Button */}
            <div className="pt-2">
              <button
                onClick={() => onSave(houseNumber, selectedLocation)}
                disabled={!mapAddress}
                className="w-full py-3.5 rounded-xl font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed shadow-md uppercase tracking-wider text-xs bg-[#B33A35] hover:brightness-110 cursor-pointer"
              >
                Verify & Save Address
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default AddressSelectionModal;
