export interface CityOption {
  name: string;
  countryCode: string;
  latFuzzy: number;
  lngFuzzy: number;
  timezone: string;
}

export interface CountryConfig {
  code: string;
  name: string;
  currency: string;
  currencySymbol: string;
  defaultTimezone: string;
  phoneDialCode: string;
  cities: CityOption[];
}

export const SUPPORTED_COUNTRIES: CountryConfig[] = [
  {
    code: 'BD',
    name: 'Bangladesh',
    currency: 'BDT',
    currencySymbol: '৳',
    defaultTimezone: 'Asia/Dhaka',
    phoneDialCode: '+880',
    cities: [
      { name: 'Dhaka', countryCode: 'BD', latFuzzy: 23.81, lngFuzzy: 90.41, timezone: 'Asia/Dhaka' },
      { name: 'Chattogram', countryCode: 'BD', latFuzzy: 22.36, lngFuzzy: 91.78, timezone: 'Asia/Dhaka' },
      { name: 'Sylhet', countryCode: 'BD', latFuzzy: 24.90, lngFuzzy: 91.87, timezone: 'Asia/Dhaka' },
      { name: 'Rajshahi', countryCode: 'BD', latFuzzy: 24.37, lngFuzzy: 88.60, timezone: 'Asia/Dhaka' },
      { name: 'Khulna', countryCode: 'BD', latFuzzy: 22.85, lngFuzzy: 89.54, timezone: 'Asia/Dhaka' },
      { name: 'Barishal', countryCode: 'BD', latFuzzy: 22.70, lngFuzzy: 90.35, timezone: 'Asia/Dhaka' },
      { name: 'Rangpur', countryCode: 'BD', latFuzzy: 25.74, lngFuzzy: 89.28, timezone: 'Asia/Dhaka' },
      { name: 'Mymensingh', countryCode: 'BD', latFuzzy: 24.75, lngFuzzy: 90.41, timezone: 'Asia/Dhaka' },
    ],
  },
  {
    code: 'IN',
    name: 'India',
    currency: 'INR',
    currencySymbol: '₹',
    defaultTimezone: 'Asia/Kolkata',
    phoneDialCode: '+91',
    cities: [
      { name: 'Kolkata', countryCode: 'IN', latFuzzy: 22.57, lngFuzzy: 88.36, timezone: 'Asia/Kolkata' },
      { name: 'Mumbai', countryCode: 'IN', latFuzzy: 19.08, lngFuzzy: 72.88, timezone: 'Asia/Kolkata' },
      { name: 'Bengaluru', countryCode: 'IN', latFuzzy: 12.97, lngFuzzy: 77.59, timezone: 'Asia/Kolkata' },
      { name: 'New Delhi', countryCode: 'IN', latFuzzy: 28.61, lngFuzzy: 77.21, timezone: 'Asia/Kolkata' },
    ],
  },
  {
    code: 'GB',
    name: 'United Kingdom',
    currency: 'GBP',
    currencySymbol: '£',
    defaultTimezone: 'Europe/London',
    phoneDialCode: '+44',
    cities: [
      { name: 'London', countryCode: 'GB', latFuzzy: 51.51, lngFuzzy: -0.13, timezone: 'Europe/London' },
      { name: 'Manchester', countryCode: 'GB', latFuzzy: 53.48, lngFuzzy: -2.24, timezone: 'Europe/London' },
    ],
  },
  {
    code: 'US',
    name: 'United States',
    currency: 'USD',
    currencySymbol: '$',
    defaultTimezone: 'America/New_York',
    phoneDialCode: '+1',
    cities: [
      { name: 'New York', countryCode: 'US', latFuzzy: 40.71, lngFuzzy: -74.01, timezone: 'America/New_York' },
      { name: 'San Francisco', countryCode: 'US', latFuzzy: 37.77, lngFuzzy: -122.42, timezone: 'America/Los_Angeles' },
    ],
  },
  {
    code: 'CA',
    name: 'Canada',
    currency: 'CAD',
    currencySymbol: 'C$',
    defaultTimezone: 'America/Toronto',
    phoneDialCode: '+1',
    cities: [
      { name: 'Toronto', countryCode: 'CA', latFuzzy: 43.65, lngFuzzy: -79.38, timezone: 'America/Toronto' },
      { name: 'Vancouver', countryCode: 'CA', latFuzzy: 49.28, lngFuzzy: -123.12, timezone: 'America/Vancouver' },
    ],
  },
  {
    code: 'SG',
    name: 'Singapore',
    currency: 'SGD',
    currencySymbol: 'S$',
    defaultTimezone: 'Asia/Singapore',
    phoneDialCode: '+65',
    cities: [
      { name: 'Singapore', countryCode: 'SG', latFuzzy: 1.35, lngFuzzy: 103.82, timezone: 'Asia/Singapore' },
    ],
  },
  {
    code: 'AE',
    name: 'United Arab Emirates',
    currency: 'AED',
    currencySymbol: 'د.إ',
    defaultTimezone: 'Asia/Dubai',
    phoneDialCode: '+971',
    cities: [
      { name: 'Dubai', countryCode: 'AE', latFuzzy: 25.20, lngFuzzy: 55.27, timezone: 'Asia/Dubai' },
    ],
  },
];

export const ALL_CITIES: CityOption[] = SUPPORTED_COUNTRIES.flatMap((c) => c.cities);

export const DEFAULT_COUNTRY_CODE = import.meta.env.VITE_DEFAULT_COUNTRY || 'BD';

export function getCountryByCode(code: string): CountryConfig {
  return SUPPORTED_COUNTRIES.find((c) => c.code === code) ?? SUPPORTED_COUNTRIES[0];
}

export function formatLocalTimestamp(isoString: string, timezone = 'Asia/Dhaka'): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(isoString));
  } catch {
    return new Date(isoString).toLocaleString();
  }
}
