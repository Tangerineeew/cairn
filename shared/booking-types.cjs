'use strict';

// The booking types TREK offers under Bookings, in its order, with its keys, names, icons (Lucide) and colours. Copied from TREK 5.3.1
// because neither its plugin API nor its SDK has them: client/src/components/Planner/reservationFormModel.ts and
// bookings/bookingsModel.ts, shared/src/i18n/{zh,en}/reservations.ts. The rest is ours, and is all that sets the types apart.
//   stay      lasts nights and becomes an accommodation, as `isStay` in TREK; the others become a place, with a booking if asked for
//   asks      what a comparison takes besides its name and first date
//   top       what a score of 10 means
//   example   a name for a comparison
//   category  the place category TREK comes with that fits, by icon and name
//   hours     that it has opening hours, with lunch and dinner apart if it serves `meals`, and what the time it is booked for,
//             its day and its hour are called
//   criteria  what a new comparison starts from; `icon` is one of those in client/criterion-icons.ts
//   pictures  what its pictures usually show; the types without any take whatever is typed
// Words are in Chinese and in English. Any after that are what it was called before, which is still stored.
const criterion = (zh, en, type, more = {}) => ({ label: [zh, en], type, ...more });
const RATING = criterion('评分', 'Rating', 'rating', { better: 'high', icon: 'star' });
// Not the address, which every candidate has a field for.
const ACCESS = criterion('交通', 'Getting there', 'text', { icon: 'train' });
const DURATION = criterion('时长', 'Duration', 'text', { icon: 'hourglass' });
const CANCELLATION = criterion('免费取消截止', 'Free cancellation until', 'date', { icon: 'cancellation' });
const PER_PERSON = criterion('每人价格', 'Price per person', 'money', { better: 'low', basis: 'person' });
const TOTAL = criterion('总价', 'Total price', 'money', { better: 'low' });
const NON_SMOKING = criterion('禁烟', 'Non-smoking', 'bool', { icon: 'smokeless' });

const BOOKING_TYPES = [
  {
    id: 'hotel',
    name: ['住宿', 'Accommodation'],
    color: '#8b5cf6',
    icon: 'M10 22v-6.57M12 11h.01M12 7h.01M14 15.43V22M15 16a5 5 0 0 0-6 0M16 11h.01M16 7h.01M8 11h.01M8 7h.01M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z',
    stay: true,
    asks: ['date_to', 'guests', 'rooms'],
    top: ['非常想住', 'Really want to stay'],
    example: ['河边住两晚', 'two nights by the river'],
    category: ['🏨', 'Hotel'],
    pictures: [
      ['外观', 'Exterior'],
      ['房间', 'Room'],
      ['餐饮', 'Dining'],
      ['公共区域', 'Common areas'],
      ['周边', 'Surroundings'],
    ],
    criteria: [
      criterion('价格', 'Price', 'money', { better: 'low' }),
      criterion('星级', 'Stars', 'stars'),
      RATING,
      criterion('特色', 'Highlights', 'tags', { icon: 'sparkles' }),
      // Getting there belongs here too.
      criterion('附近', 'Nearby', 'tags', {
        icon: 'pin',
        options: [
          ['地铁站', 'Metro station'],
          ['便利店', 'Convenience store'],
          ['超市', 'Supermarket'],
          ['餐厅', 'Restaurants'],
        ],
      }),
      criterion('服务及设施', 'Services and facilities', 'tags', {
        icon: 'bell',
        options: [
          ['电梯', 'Elevator', 'Lift'],
          ['空调', 'Air conditioning'],
          ['浴缸', 'Bathtub'],
          ['洗衣', 'Laundry'],
          ['行李寄存', 'Luggage storage'],
          ['停车', 'Parking'],
        ],
      }),
      criterion('房型', 'Room type', 'text', { icon: 'door' }),
      criterion('面积', 'Size', 'number', { icon: 'ruler', unit: 'm²' }),
      // Often a range, such as 2–17.
      criterion('楼层', 'Floor', 'text', { icon: 'stairs' }),
      criterion('床型和数量', 'Beds', 'tags', {
        icon: 'bed',
        options: [
          ['1张双人床', '1 double bed'],
          ['2张单人床', '2 single beds'],
          ['1张单人床', '1 single bed'],
        ],
      }),
      // These two change with the plan that is booked, as the price does.
      criterion('餐食', 'Meals', 'choice', {
        icon: 'meals',
        options: [
          ['不含', 'None'],
          ['早餐', 'Breakfast'],
          ['早晚餐', 'Breakfast and dinner'],
        ],
      }),
      criterion('取消政策', 'Cancellation', 'choice', {
        icon: 'cancellation',
        options: [
          ['免费取消', 'Free cancellation'],
          ['限时免费取消', 'Free until a deadline'],
          ['不可取消', 'Non-refundable'],
        ],
      }),
      criterion('政策', 'Policies', 'text', { icon: 'scroll' }),
      criterion('有窗', 'Window', 'bool', { icon: 'window' }),
      NON_SMOKING,
      criterion('免费 Wi-Fi', 'Free Wi-Fi', 'bool', { icon: 'wifi' }),
      criterion('私人卫浴', 'Private bathroom', 'bool', { icon: 'bath' }),
    ],
  },
  {
    id: 'restaurant',
    name: ['餐厅', 'Restaurant'],
    color: '#ef4444',
    icon: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7',
    stay: false,
    asks: ['guests'],
    top: ['非常想吃', 'Really want to eat'],
    example: ['最后一晚的晚餐', 'dinner on the last night'],
    category: ['🍽️', 'Restaurant'],
    hours: { meals: true, booked: ['预约', 'Reservation'], date: ['预约日期', 'Reservation date'], time: ['预约时间', 'Reservation time'] },
    pictures: [
      ['菜品', 'Dishes'],
      ['菜单', 'Menu'],
      ['环境', 'Ambience'],
    ],
    criteria: [
      criterion('价格', 'Price', 'money', { better: 'low', basis: 'person' }),
      RATING,
      criterion('分类', 'Category', 'tags', { icon: 'chef' }),
      criterion('支付方法', 'Payment', 'tags', {
        icon: 'card',
        options: [
          ['移动支付/电子钱包', 'Mobile payment / e-wallet'],
          ['银行卡', 'Bank card'],
          ['现金', 'Cash'],
          ['交通系预付卡', 'Prepaid transit card'],
        ],
      }),
      criterion('预约', 'Reservation', 'choice', {
        icon: 'booking',
        options: [
          ['无需预约', 'Not needed'],
          ['建议预约', 'Recommended'],
          ['必须预约', 'Required'],
        ],
      }),
      NON_SMOKING,
    ],
  },
  {
    id: 'event',
    name: ['活动', 'Event'],
    color: '#f59e0b',
    icon: 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
    stay: false,
    asks: ['date_to', 'guests'],
    top: ['非常想参加', 'Really want to go'],
    example: ['周六晚上的演出', 'a show on Saturday night'],
    category: ['🎯', 'Activity'],
    pictures: [],
    criteria: [PER_PERSON, RATING, DURATION, ACCESS, CANCELLATION],
  },
  {
    id: 'tour',
    name: ['导览游', 'Guided tour'],
    color: '#10b981',
    icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
    stay: false,
    asks: ['date_to', 'guests'],
    top: ['非常想参加', 'Really want to join'],
    example: ['山谷一日导览', 'a day in the valley'],
    category: ['🎯', 'Activity'],
    pictures: [],
    criteria: [
      PER_PERSON,
      RATING,
      DURATION,
      criterion('讲解语言', 'Language', 'text', { icon: 'languages' }),
      criterion('包含内容', 'What is included', 'text', { icon: 'package' }),
      criterion('集合地点', 'Meeting point', 'text', { icon: 'flag' }),
      CANCELLATION,
    ],
  },
  {
    id: 'parking',
    name: ['停车', 'Parking'],
    color: '#2563eb',
    icon: 'M9 12h4a2 2 0 0 0 0-4H9.5a.5.5 0 0 0-.5.5V16M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    stay: false,
    asks: ['date_to'],
    top: ['非常合适', 'A perfect fit'],
    example: ['老城附近停车', 'parking near the old town'],
    category: ['🚌', 'Transport'],
    hours: { meals: false, booked: ['停车', 'Parking'], date: ['停车日期', 'Parking date'], time: ['停车时间', 'Parking time'] },
    pictures: [],
    criteria: [
      TOTAL,
      criterion('步行时间（分钟）', 'Walk (minutes)', 'number', { better: 'low', icon: 'footprints' }),
      criterion('车辆限制', 'Vehicle limits', 'text', { icon: 'car' }),
      criterion('可预约', 'Can be reserved', 'bool', { icon: 'booking' }),
    ],
  },
  {
    id: 'other',
    name: ['其他', 'Other'],
    color: '#6b7280',
    icon: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
    stay: false,
    asks: ['date_to', 'guests'],
    top: ['非常想选', 'Really want it'],
    example: ['带回家的伴手礼', 'gifts to bring home'],
    category: ['📍', 'Other'],
    pictures: [],
    criteria: [criterion('价格', 'Price', 'money', { better: 'low' }), RATING, ACCESS],
  },
];

// Every criterion a comparison may have started from, today's first. The rest was offered until 2026-12-31 and is still stored.
// Goes once `SELECT DISTINCT label FROM criteria` finds none of it in any installation.
const BUILT_IN = [
  ...BOOKING_TYPES.flatMap(({ criteria }) => criteria),
  criterion('营业时间', 'Opening hours', 'text', { icon: 'clock' }),
  criterion('支付方法', 'Payment', 'tags', {
    icon: 'card',
    options: [
      ['现金', 'Cash'],
      ['信用卡', 'Credit card'],
      ['交通卡', 'Transit card'],
      ['扫码支付', 'QR payment'],
    ],
  }),
  // One with a value that is no whole number of stars stays a number.
  criterion('星级', 'Stars', 'number'),
  criterion('房型和床', 'Room and beds', 'text', { icon: 'bed' }),
  criterion('独立卫浴', 'Private bathroom', 'bool', { icon: 'bath' }),
  criterion('菜系', 'Cuisine', 'text', { icon: 'chef' }),
  criterion('预订方式', 'How to book', 'text', { icon: 'booking' }),
  criterion('位置', 'Location', 'text', { icon: 'pin' }),
  criterion('面积（m²）', 'Size (m²)', 'number', { icon: 'ruler' }),
  criterion('取消政策', 'Cancellation', 'text', { icon: 'cancellation' }),
  criterion('浴场', 'Public bath', 'bool'),
  criterion('洗衣', 'Laundry', 'bool'),
  criterion('停车', 'Parking', 'bool'),
  criterion('人均价格', 'Price per person', 'money'),
  criterion('想尝试的菜', 'Dishes to try', 'text'),
  criterion('想吃的菜', 'Dishes to try', 'text'),
  criterion('午餐或晚餐', 'Lunch or dinner', 'choice', {
    options: [
      ['午餐', 'Lunch'],
      ['晚餐', 'Dinner'],
      ['都可以', 'Either'],
    ],
  }),
  criterion('休息日', 'Closed on', 'text'),
  criterion('怎么订', 'How to book', 'text'),
  criterion('排队', 'Queue', 'text'),
  criterion('付款方式', 'Payment', 'text', { icon: 'card' }),
  criterion('可预订', 'Can be booked', 'bool'),
  criterion('订得到', 'Can be booked', 'bool'),
];

// A label from these lists is kept in English, whoever chose it, so it reads in everybody's own language; any other as it was typed.
const LABELS = BOOKING_TYPES.flatMap(({ pictures }) => pictures);
// What was offered until 2026-12-29. Pictures still carry these, so they are read in either language; the third word is the label that
// says the same today. Goes once `SELECT DISTINCT label FROM images` finds none of their English words in any installation.
const FORMER = [
  ['客房', 'Room', 'Room'],
  ['餐食', 'Meals', 'Dining'],
  ['店内', 'Interior', 'Ambience'],
  ['大厅', 'Lobby'],
  ['浴室', 'Bathroom'],
  ['现场', 'Venue'],
  ['座位', 'Seats'],
  ['海报', 'Poster'],
  ['景点', 'Sights'],
  ['行程', 'Itinerary'],
  ['集合地点', 'Meeting point'],
  ['交通工具', 'Vehicle'],
  ['入口', 'Entrance'],
  ['车位', 'Spaces'],
  ['收费牌', 'Price board'],
  ['细节', 'Details'],
];
function pictureLabel(text) {
  const said = text.trim().toLowerCase();
  const by = (list) => list.find((words) => words.some((word) => word.toLowerCase() === said));
  const former = by(FORMER);
  return by(LABELS) ?? (former?.[2] ? LABELS.find(([, english]) => english === former[2]) : former);
}
const PICTURES = [...LABELS, ...FORMER.filter(([, , now]) => !now)];
// The form a label is kept in and compared by.
const keptLabel = (text) => pictureLabel(text)?.[1] ?? text.trim();

const bookingType = (id) => BOOKING_TYPES.find((type) => type.id === id);

// The keys under which TREK keeps the times of a stay, and of any other booking.
const STAY_TIMES = ['check_in', 'check_in_end', 'check_out'];
const BOOKING_TIMES = ['reservation_time', 'reservation_end_time'];

const isClock = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

// A stay lasts at least one night; anything else may begin and end on the same day.
const datesFit = ({ stay }, from, to) => !from || !to || to > from || (!stay && to === from);

// TREK writes the start and end of a booking as `2027-04-02`, `2027-04-02T19:00` or, without a date, `19:00`.
function partsOf(moment) {
  const [, date = null, time = null] = /^(\d{4}-\d{2}-\d{2})?T?(.+)?$/.exec(moment ?? '') ?? [];
  return { date, time };
}
const momentOf = (date, time) => [date, time].filter(Boolean).join('T') || null;

const DAY_MS = 86_400_000;
// The start and end a candidate would be booked for. What it leaves open comes from its comparison; `day` is the date of the trip day
// it is put on, which the end moves along with.
function bookingTimes(candidate, comparison, day = null) {
  const [from, to] = BOOKING_TIMES.map((name) => partsOf(candidate[name]));
  const planned = from.date ?? comparison.date_from;
  const start = day ?? planned;
  let end = to.date ?? (from.date ? null : comparison.date_to);
  if (end && day && planned)
    end = new Date(Date.parse(end) + Date.parse(day) - Date.parse(planned)).toISOString().slice(0, 10);
  if ((!end && to.time) || (end && !planned && end < start)) end = start;
  return { reservation_time: momentOf(start, from.time), reservation_end_time: momentOf(end, to.time) };
}

// Whether that ends after it starts, as TREK has it: with a time on both sides the end comes later, otherwise only the dates count.
function momentsFit(candidate, comparison, day) {
  const { reservation_time: start, reservation_end_time: end } = bookingTimes(candidate, comparison, day);
  const [from, to] = [partsOf(start), partsOf(end)];
  if (!start || !end || !from.date !== !to.date) return true;
  return from.time && to.time ? end > start : !from.date || to.date >= from.date;
}

module.exports = {
  BOOKING_TYPES,
  BUILT_IN,
  PICTURES,
  STAY_TIMES,
  BOOKING_TIMES,
  bookingType,
  pictureLabel,
  keptLabel,
  isClock,
  datesFit,
  partsOf,
  momentOf,
  momentsFit,
  bookingTimes,
};
