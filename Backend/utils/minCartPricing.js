/**
 * Category-wise minimum-cart charge (Category.minCartAmount / minCartServiceCharge).
 *
 * A category can require a minimum cart value. A cart below it is still bookable — never
 * blocked. There is no separate "top-up" line: once the cart is below the minimum, the item/
 * service itself is simply billed at the minimum amount (`effectiveBase`), and a flat
 * `serviceCharge` is added on top. A cart that already meets the minimum is billed at its own
 * actual total, with no service charge.
 *
 * Pulled out of userBookingController.createBooking so it can be unit tested in isolation,
 * the same way commissionService's pure functions are.
 */
const calculateMinCartCharge = ({ cartTotal, minCartAmount, minCartServiceCharge }) => {
  const amount = Number(minCartAmount) || 0;
  // A negative/garbage cart total isn't a real state, but must never let effectiveBase read as
  // lower than it should — clamp to 0 rather than trust it.
  const total = Math.max(0, Number(cartTotal) || 0);

  const applies = amount > 0 && total < amount;

  return {
    applies,
    effectiveBase: applies ? amount : total,
    serviceCharge: applies ? (Number(minCartServiceCharge) || 0) : 0
  };
};

module.exports = { calculateMinCartCharge };
