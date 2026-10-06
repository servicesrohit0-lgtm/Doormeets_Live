import React from 'react';
import ConsultantPageRenderer from '../../../../../components/consultant/ConsultantPageRenderer';
import ConsultantElementDetailRenderer from '../../../../../components/consultant/ConsultantElementDetailRenderer';

// Live preview of the customer's phone screen, rendered with the SAME components the customer app
// uses - so what the admin sees here is what customers get. It reflects unsaved edits too.
//   mode 'page'    -> the room page (tapping a product opens its page, as on the phone)
//   mode 'element' -> one product's page
// `transform` on the frame makes the renderers' fixed bottom bars stay inside the frame instead of
// sticking to the admin window.
const ConsultantPreviewPanel = ({
  mode = 'page',
  page,
  products = [],
  element = null,
  categoryName = 'Design',
  zones = [],
  zoneId = '',
  onZoneChange,
  title = 'Customer preview'
}) => (
  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
    <div className="flex items-center justify-between gap-2 mb-3">
      <div>
        <p className="text-sm font-bold text-gray-900">{title}</p>
        <p className="text-[11px] text-gray-500">Updates as you type</p>
      </div>
      {zones.length > 0 && (
        <select
          value={zoneId}
          onChange={(e) => onZoneChange?.(e.target.value)}
          className="text-xs font-semibold border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
          title="Show the prices customers in this zone see"
        >
          <option value="">Default prices</option>
          {zones.map((z) => <option key={z._id} value={z._id}>{z.name}</option>)}
        </select>
      )}
    </div>

    <div className="mx-auto w-[340px] rounded-[2.2rem] border-[9px] border-gray-900 bg-gray-900 shadow-xl overflow-hidden">
      <div
        className="relative bg-white h-[640px] overflow-hidden"
        style={{ transform: 'translateZ(0)' }}
      >
        <div className="absolute inset-0 overflow-y-auto overscroll-contain">
          {mode === 'element' && element ? (
            <ConsultantElementDetailRenderer
              key={element._id || 'element'}
              product={element}
              categoryName={categoryName}
              consultationFee={Number(page?.consultationFee) || 0}
              consultationNote={page?.consultationNote || ''}
            />
          ) : (
            <ConsultantPageRenderer
              key="page"
              page={page}
              products={products}
              interactive={false}
              selectedProducts={[]}
            />
          )}
        </div>
      </div>
    </div>
    <p className="text-[11px] text-gray-500 text-center mt-3">
      Prices come from Services → Pricing and are shown for the zone selected above.
    </p>
  </div>
);

export default ConsultantPreviewPanel;
