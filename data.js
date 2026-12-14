// 100% SYNTHETIC DEMO DATA — ZERO REAL CLIENT INFORMATION
// Designed for RIA advisor review prep, portfolio X-Ray, and human-gated CRM workflows.

export const MODEL_PRESETS = {
  growth: {
    label: "Growth 80/20",
    targets: { "US Equity": 56, "Intl Equity": 24, "Fixed Income": 16, "Cash & Sweep": 4 }
  },
  balanced: {
    label: "Balanced 60/40",
    targets: { "US Equity": 42, "Intl Equity": 18, "Fixed Income": 35, "Cash & Sweep": 5 }
  },
  preservation: {
    label: "Preservation 40/60",
    targets: { "US Equity": 28, "Intl Equity": 12, "Fixed Income": 52, "Cash & Sweep": 8 }
  }
};

// Realistic ETF / Mutual Fund look-through weights (%) for top mega-cap constituents
export const FUND_LOOKTHROUGH = {
  SPY:  { AAPL: 7.1, MSFT: 6.5, NVDA: 6.8, AMZN: 3.9, META: 2.6, GOOGL: 3.8 },
  VTI:  { AAPL: 6.4, MSFT: 5.9, NVDA: 6.1, AMZN: 3.5, META: 2.3, GOOGL: 3.4 },
  ITOT: { AAPL: 6.3, MSFT: 5.8, NVDA: 6.0, AMZN: 3.5, META: 2.3, GOOGL: 3.3 },
  QQQ:  { AAPL: 9.2, MSFT: 8.4, NVDA: 8.9, AMZN: 5.4, META: 4.8, GOOGL: 5.2 },
  VUG:  { AAPL: 11.4, MSFT: 10.6, NVDA: 10.8, AMZN: 6.2, META: 4.5, GOOGL: 5.8 },
  AGTHX:{ AAPL: 5.5, MSFT: 7.2, NVDA: 6.4, AMZN: 4.4, META: 5.1, GOOGL: 4.1 },
  FBGRX:{ AAPL: 8.6, MSFT: 8.1, NVDA: 11.2, AMZN: 6.8, META: 5.2, GOOGL: 4.6 }
};

// Lower-cost ETF equivalents for fee-drag comparison
export const FEE_ALTERNATIVES = {
  AGTHX: { ticker: "VUG",  name: "Vanguard Growth ETF",       bps: 4 },
  FBGRX: { ticker: "QQQM", name: "Invesco NASDAQ 100 ETF",    bps: 15 },
  PIMIX: { ticker: "AGG",  name: "iShares Core US Agg Bond",  bps: 3 },
  DODFX: { ticker: "VXUS", name: "Vanguard Total Intl Stock", bps: 7 },
  ABALX: { ticker: "AOR",  name: "iShares Core 60/40 ETF",    bps: 15 }
};

export const HOUSEHOLDS = [
  {
    id: "chen-trust",
    name: "Chen Family Trust",
    meetingTime: "Today · 2:00 PM PT",
    advisor: "David Lin, CFP®",
    primaryAge: 73,
    taxBracket: "35% Fed / 9.3% CA",
    custodians: ["Schwab", "Fidelity"],
    ipsModel: {
      label: "Household IPS (60/40 Balanced)",
      targets: { "US Equity": 42, "Intl Equity": 18, "Fixed Income": 35, "Cash & Sweep": 5 }
    },
    rmd: {
      requiredAnnual: 118400,
      takenYtd: 75800,
      deadline: "Dec 31"
    },
    defaultCashNeed: 125000,
    cashNeedReason: "Remaining RMD ($42,600) + Q1 Kitchen Remodel Draw ($82,400)",
    income: [
      { label: "Social Security (Combined)", annual: 74400 },
      { label: "CalPERS Pension", annual: 62000 },
      { label: "Portfolio Yield & Divs", annual: 98500 },
      { label: "Target Annual Spending", annual: 220000 }
    ],
    estateCompliance: {
      advDelivered: "Current (2026-03-14)",
      beneficiariesVerified: "Verified · Trust Primary",
      cpaContact: "Rachel Morales, CPA (Morales Tax LLP)",
      attorneyContact: "Hannah Park, JD (Bay Estate Counsel)"
    },
    crmNotes: [
      {
        date: "2026-12-08",
        author: "Wealthbox Note · Client Call",
        title: "Q1 remodel draw & Dec RMD reminder",
        body: "Margaret confirmed they want ~$82K liquid by early January for the Lafayette kitchen remodel and want to wrap up the remaining 2026 IRA RMD ($42,600) before Dec 20. Asked whether any of the high-fee legacy mutual funds in the rollover IRA should be cleaned up."
      },
      {
        date: "2026-11-29",
        author: "Wealthbox Task · Overdue (CPA Loop)",
        title: "Send realized gain/loss estimate to Rachel Morales, CPA",
        body: "CPA asked for year-end taxable realized gain estimate before December tax projection call. Watch wash-sale window on recent Schwab dividend reinvestment in VTI."
      },
      {
        date: "2026-10-17",
        author: "Wealthbox Note · Estate Review",
        title: "Trust restatement executed — confirm Schwab TOD titling",
        body: "Attorney Hannah Park delivered updated Chen Revocable Trust certificate. Need to confirm Fidelity Rollover IRA contingent beneficiary matches trust amendment."
      }
    ],
    holdings: [
      { id: "c1", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "SWVXX", name: "Schwab Value Advantage MMF", assetClass: "Cash & Sweep", marketValue: 245000, costBasis: 245000, expenseRatioBps: 34, holdingPeriod: "ST", recentBuyDays: 999 },
      { id: "c2", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "VTI", name: "Vanguard Total Stock Mkt ETF", assetClass: "US Equity", marketValue: 685000, costBasis: 420000, expenseRatioBps: 3, holdingPeriod: "LT", recentBuyDays: 14 },
      { id: "c3", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "QQQ", name: "Invesco QQQ Trust", assetClass: "US Equity", marketValue: 540000, costBasis: 310000, expenseRatioBps: 20, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c4", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "AAPL", name: "Apple Inc.", assetClass: "US Equity", marketValue: 315000, costBasis: 140000, expenseRatioBps: 0, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c5", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "ITOT", name: "iShares Core S&P Total US Stock", assetClass: "US Equity", marketValue: 180000, costBasis: 196500, expenseRatioBps: 3, holdingPeriod: "ST", recentBuyDays: 14 },
      { id: "c6", account: "Chen Revocable Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "MUB", name: "iShares National Muni Bond ETF", assetClass: "Fixed Income", marketValue: 590000, costBasis: 612000, expenseRatioBps: 5, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c7", account: "Kenneth Rollover IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "AGTHX", name: "American Funds Growth Fund A", assetClass: "US Equity", marketValue: 520000, costBasis: 340000, expenseRatioBps: 64, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c8", account: "Kenneth Rollover IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "FBGRX", name: "Fidelity Blue Chip Growth", assetClass: "US Equity", marketValue: 310000, costBasis: 195000, expenseRatioBps: 79, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c9", account: "Kenneth Rollover IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "PIMIX", name: "PIMCO Income Fund Instl", assetClass: "Fixed Income", marketValue: 560000, costBasis: 575000, expenseRatioBps: 62, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c10", account: "Kenneth Rollover IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "DODFX", name: "Dodge & Cox International Stock", assetClass: "Intl Equity", marketValue: 410000, costBasis: 335000, expenseRatioBps: 62, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c11", account: "Margaret Roth IRA (Schwab)", custodian: "Schwab", bucket: "Tax-Free", ticker: "VUG", name: "Vanguard Growth ETF", assetClass: "US Equity", marketValue: 285000, costBasis: 165000, expenseRatioBps: 4, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "c12", account: "Margaret Roth IRA (Schwab)", custodian: "Schwab", bucket: "Tax-Free", ticker: "VXUS", name: "Vanguard Total Intl Stock ETF", assetClass: "Intl Equity", marketValue: 180000, costBasis: 145000, expenseRatioBps: 7, holdingPeriod: "LT", recentBuyDays: 999 }
    ]
  },
  {
    id: "patel-exec",
    name: "Patel Executive Household",
    meetingTime: "Today · 3:30 PM PT",
    advisor: "David Lin, CFP®",
    primaryAge: 52,
    taxBracket: "37% Fed / 12.3% CA",
    custodians: ["Schwab", "Fidelity"],
    ipsModel: {
      label: "Household IPS (75/25 Growth)",
      targets: { "US Equity": 54, "Intl Equity": 21, "Fixed Income": 20, "Cash & Sweep": 5 }
    },
    rmd: {
      requiredAnnual: 0,
      takenYtd: 0,
      deadline: "N/A (Age 52)"
    },
    defaultCashNeed: 350000,
    cashNeedReason: "PE Fund IV Capital Call due in 18 days ($350,000 wire)",
    income: [
      { label: "Executive Base + Bonus", annual: 680000 },
      { label: "Quarterly RSU Vests", annual: 420000 },
      { label: "Dividends & Munis", annual: 112000 },
      { label: "Target Annual Spending", annual: 390000 }
    ],
    estateCompliance: {
      advDelivered: "Current (2026-04-02)",
      beneficiariesVerified: "Verified · Spouse Primary",
      cpaContact: "Kenji Sato, CPA (Sato Advisory)",
      attorneyContact: "M. Alvarez, JD"
    },
    crmNotes: [
      {
        date: "2026-12-11",
        author: "Wealthbox Note · Urgent Cash Notice",
        title: "PE Fund IV $350K capital call notice received",
        body: "Vikram forwarded the capital call notice due Jan 2. Wants to raise $350,000 cleanly without triggering short-term gains or wash sales against his recent ITOT purchase 11 days ago."
      },
      {
        date: "2026-12-03",
        author: "Wealthbox Note · Concentrated Stock",
        title: "Q4 RSU vest pushed single-stock NVDA/MSFT exposure higher",
        body: "Single-stock employer & mega-cap tech exposure is pushing above the 15% IPS concentration cap. Discuss systematic quarterly diversification schedule."
      }
    ],
    holdings: [
      { id: "p1", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "SPAXX", name: "Cash & Treasury Sweep", assetClass: "Cash & Sweep", marketValue: 215000, costBasis: 215000, expenseRatioBps: 42, holdingPeriod: "ST", recentBuyDays: 999 },
      { id: "p2", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "NVDA", name: "NVIDIA Corp (RSU / Direct)", assetClass: "US Equity", marketValue: 1180000, costBasis: 490000, expenseRatioBps: 0, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p3", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "VTI", name: "Vanguard Total Stock Mkt ETF", assetClass: "US Equity", marketValue: 1340000, costBasis: 1410000, expenseRatioBps: 3, holdingPeriod: "ST", recentBuyDays: 11 },
      { id: "p4", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "ITOT", name: "iShares Core S&P Total US Stock", assetClass: "US Equity", marketValue: 640000, costBasis: 612000, expenseRatioBps: 3, holdingPeriod: "LT", recentBuyDays: 11 },
      { id: "p5", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "QQQ", name: "Invesco QQQ Trust", assetClass: "US Equity", marketValue: 920000, costBasis: 640000, expenseRatioBps: 20, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p6", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "MUB", name: "iShares National Muni Bond ETF", assetClass: "Fixed Income", marketValue: 1090000, costBasis: 1138000, expenseRatioBps: 5, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p7", account: "Patel Joint WROS (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "VXUS", name: "Vanguard Total Intl Stock ETF", assetClass: "Intl Equity", marketValue: 860000, costBasis: 790000, expenseRatioBps: 7, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p8", account: "Vikram 401(k) / IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "FBGRX", name: "Fidelity Blue Chip Growth", assetClass: "US Equity", marketValue: 760000, costBasis: 480000, expenseRatioBps: 79, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p9", account: "Vikram 401(k) / IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "PIMIX", name: "PIMCO Income Fund Instl", assetClass: "Fixed Income", marketValue: 615000, costBasis: 625000, expenseRatioBps: 62, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "p10", account: "Priya Backdoor Roth (Schwab)", custodian: "Schwab", bucket: "Tax-Free", ticker: "SPY", name: "SPDR S&P 500 ETF Trust", assetClass: "US Equity", marketValue: 540000, costBasis: 360000, expenseRatioBps: 9, holdingPeriod: "LT", recentBuyDays: 999 }
    ]
  },
  {
    id: "holloway-retirees",
    name: "Holloway Retirees",
    meetingTime: "Tomorrow · 10:00 AM PT",
    advisor: "David Lin, CFP®",
    primaryAge: 76,
    taxBracket: "24% Fed / 6.0% CA",
    custodians: ["Fidelity", "Schwab"],
    ipsModel: {
      label: "Household IPS (45/55 Income)",
      targets: { "US Equity": 32, "Intl Equity": 13, "Fixed Income": 47, "Cash & Sweep": 8 }
    },
    rmd: {
      requiredAnnual: 58200,
      takenYtd: 41000,
      deadline: "Dec 31"
    },
    defaultCashNeed: 69000,
    cashNeedReason: "6-Month Distribution Reserve ($69,000 = $11,500/mo) + Remaining $17,200 RMD",
    income: [
      { label: "Social Security (Combined)", annual: 68400 },
      { label: "Monthly Portfolio Draw", annual: 138000 },
      { label: "Bond & Div Interest", annual: 79200 },
      { label: "Target Annual Spending", annual: 196000 }
    ],
    estateCompliance: {
      advDelivered: "Current (2026-02-19)",
      beneficiariesVerified: "FLAG: Secondary IRA beneficiary outdated",
      cpaContact: "T. Nguyen, CPA",
      attorneyContact: "S. O'Connor, JD"
    },
    crmNotes: [
      {
        date: "2026-12-09",
        author: "Wealthbox Note · Operations Alert",
        title: "IRA beneficiary audit flag + QCD request",
        body: "Annual custodian audit flagged that Robert's Traditional IRA contingent beneficiary lists an older 2014 trust name. Also wants to satisfy the remaining $17,200 RMD via a Qualified Charitable Distribution (QCD) to Bay Area Food Bank."
      },
      {
        date: "2026-11-18",
        author: "Wealthbox Note · Review Prep",
        title: "Refill 6-month cash bucket before January",
        body: "Keep $11,500/mo automatic ACH distribution funded cleanly with at least 6 months in money market sweep."
      }
    ],
    holdings: [
      { id: "h1", account: "Holloway Joint Brokerage (Fidelity)", custodian: "Fidelity", bucket: "Taxable", ticker: "SPAXX", name: "Fidelity Govt Money Market", assetClass: "Cash & Sweep", marketValue: 92000, costBasis: 92000, expenseRatioBps: 42, holdingPeriod: "ST", recentBuyDays: 999 },
      { id: "h2", account: "Holloway Joint Brokerage (Fidelity)", custodian: "Fidelity", bucket: "Taxable", ticker: "SPY", name: "SPDR S&P 500 ETF Trust", assetClass: "US Equity", marketValue: 510000, costBasis: 310000, expenseRatioBps: 9, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "h3", account: "Holloway Joint Brokerage (Fidelity)", custodian: "Fidelity", bucket: "Taxable", ticker: "MUB", name: "iShares National Muni Bond ETF", assetClass: "Fixed Income", marketValue: 485000, costBasis: 505000, expenseRatioBps: 5, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "h4", account: "Robert Traditional IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "ABALX", name: "American Funds Balanced A", assetClass: "US Equity", marketValue: 440000, costBasis: 330000, expenseRatioBps: 57, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "h5", account: "Robert Traditional IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "PIMIX", name: "PIMCO Income Fund Instl", assetClass: "Fixed Income", marketValue: 590000, costBasis: 602000, expenseRatioBps: 62, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "h6", account: "Robert Traditional IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "DODFX", name: "Dodge & Cox International Stock", assetClass: "Intl Equity", marketValue: 245000, costBasis: 215000, expenseRatioBps: 62, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "h7", account: "Susan Roth IRA (Schwab)", custodian: "Schwab", bucket: "Tax-Free", ticker: "VUG", name: "Vanguard Growth ETF", assetClass: "US Equity", marketValue: 278000, costBasis: 170000, expenseRatioBps: 4, holdingPeriod: "LT", recentBuyDays: 999 }
    ]
  },
  {
    id: "vargas-founders",
    name: "Vargas Founders Household",
    meetingTime: "Tomorrow · 1:30 PM PT",
    advisor: "David Lin, CFP®",
    primaryAge: 46,
    taxBracket: "37% Fed / 13.3% CA",
    custodians: ["Schwab", "Fidelity"],
    ipsModel: {
      label: "Household IPS (70/30 Post-Exit)",
      targets: { "US Equity": 48, "Intl Equity": 22, "Fixed Income": 25, "Cash & Sweep": 5 }
    },
    rmd: {
      requiredAnnual: 0,
      takenYtd: 0,
      deadline: "N/A (Age 46)"
    },
    defaultCashNeed: 250000,
    cashNeedReason: "Q4 Estimated Federal/CA Tax Voucher Wire ($250,000)",
    income: [
      { label: "Consulting & Board Retainers", annual: 340000 },
      { label: "Muni Ladder & Treasury Yield", annual: 218000 },
      { label: "Dividends", annual: 146000 },
      { label: "Target Annual Spending", annual: 480000 }
    ],
    estateCompliance: {
      advDelivered: "FLAG: Annual Form ADV Part 2A offer pending sign-off",
      beneficiariesVerified: "Verified · Dynasty & Revocable Trust",
      cpaContact: "Elena Novak, CPA (Novak Private Client)",
      attorneyContact: "B. Thornton, JD"
    },
    crmNotes: [
      {
        date: "2026-12-10",
        author: "Wealthbox Note · Cash Deployment",
        title: "$1.48M sitting in idle cash sweep post-secondary sale",
        body: "Elena noted Q4 estimated tax voucher ($250K) is due Jan 15. Remaining ~$860K excess cash above IPS target should be staged into CA municipal bond ladder + international equity underweight."
      },
      {
        date: "2026-12-01",
        author: "Wealthbox Compliance Task",
        title: "Confirm annual Form ADV Part 2A delivery receipt",
        body: "New Fidelity Institutional sleeve opened in November — ensure Form ADV Part 2A delivery is logged in CRM before annual compliance audit."
      }
    ],
    holdings: [
      { id: "v1", account: "Vargas Family Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "SWVXX", name: "Schwab Value Advantage MMF", assetClass: "Cash & Sweep", marketValue: 1480000, costBasis: 1480000, expenseRatioBps: 34, holdingPeriod: "ST", recentBuyDays: 999 },
      { id: "v2", account: "Vargas Family Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "VTI", name: "Vanguard Total Stock Mkt ETF", assetClass: "US Equity", marketValue: 2650000, costBasis: 2100000, expenseRatioBps: 3, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v3", account: "Vargas Family Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "QQQ", name: "Invesco QQQ Trust", assetClass: "US Equity", marketValue: 1940000, costBasis: 1490000, expenseRatioBps: 20, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v4", account: "Vargas Family Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "MSFT", name: "Microsoft Corp", assetClass: "US Equity", marketValue: 980000, costBasis: 610000, expenseRatioBps: 0, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v5", account: "Vargas Family Trust (Schwab)", custodian: "Schwab", bucket: "Taxable", ticker: "MUB", name: "iShares National Muni Bond ETF", assetClass: "Fixed Income", marketValue: 2150000, costBasis: 2210000, expenseRatioBps: 5, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v6", account: "Vargas Intl Sleeve (Fidelity)", custodian: "Fidelity", bucket: "Taxable", ticker: "VXUS", name: "Vanguard Total Intl Stock ETF", assetClass: "Intl Equity", marketValue: 1420000, costBasis: 1360000, expenseRatioBps: 7, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v7", account: "Carlos SEP-IRA (Fidelity)", custodian: "Fidelity", bucket: "Tax-Deferred", ticker: "AGTHX", name: "American Funds Growth Fund A", assetClass: "US Equity", marketValue: 940000, costBasis: 690000, expenseRatioBps: 64, holdingPeriod: "LT", recentBuyDays: 999 },
      { id: "v8", account: "Elena Roth IRA (Schwab)", custodian: "Schwab", bucket: "Tax-Free", ticker: "VUG", name: "Vanguard Growth ETF", assetClass: "US Equity", marketValue: 840000, costBasis: 520000, expenseRatioBps: 4, holdingPeriod: "LT", recentBuyDays: 999 }
    ]
  }
];

export const SAMPLE_CUSTODIAN_CSV = `account,custodian,bucket,ticker,name,assetClass,marketValue,costBasis,expenseRatioBps,holdingPeriod,recentBuyDays
Joint Trust (Schwab),Schwab,Taxable,SWVXX,Schwab Value Advantage MMF,Cash & Sweep,310000,310000,34,ST,999
Joint Trust (Schwab),Schwab,Taxable,SPY,SPDR S&P 500 ETF Trust,US Equity,820000,590000,9,LT,999
Joint Trust (Schwab),Schwab,Taxable,QQQ,Invesco QQQ Trust,US Equity,610000,405000,20,LT,999
Joint Trust (Schwab),Schwab,Taxable,AAPL,Apple Inc.,US Equity,390000,195000,0,LT,999
Joint Trust (Schwab),Schwab,Taxable,ITOT,iShares Core S&P Total US Stock,US Equity,240000,262000,3,ST,12
Joint Trust (Schwab),Schwab,Taxable,VTI,Vanguard Total Stock Mkt ETF,US Equity,450000,380000,3,LT,12
Joint Trust (Schwab),Schwab,Taxable,MUB,iShares National Muni Bond ETF,Fixed Income,740000,765000,5,LT,999
Rollover IRA (Fidelity),Fidelity,Tax-Deferred,AGTHX,American Funds Growth Fund A,US Equity,495000,320000,64,LT,999
Rollover IRA (Fidelity),Fidelity,Tax-Deferred,PIMIX,PIMCO Income Fund Instl,Fixed Income,520000,535000,62,LT,999
Rollover IRA (Fidelity),Fidelity,Tax-Deferred,DODFX,Dodge & Cox International Stock,Intl Equity,385000,315000,62,LT,999
Roth IRA (Schwab),Schwab,Tax-Free,VUG,Vanguard Growth ETF,US Equity,360000,220000,4,LT,999
Roth IRA (Schwab),Schwab,Tax-Free,VXUS,Vanguard Total Intl Stock ETF,Intl Equity,280000,235000,7,LT,999`;
