"use strict";

(() => {
  const workspace = document.querySelector("#portfolio");
  if (!workspace) return;
  const activity = document.querySelector("#activity");
  const screens = new Map([
    ["#activity", activity],
    ["#meetings", document.querySelector("#meetings")],
    ["#settings", document.querySelector("#settings")],
    ["#filings", document.querySelector("#filings")],
    ["#dividends", document.querySelector("#dividends")],
    ["#insider-trading", document.querySelector("#insider-trading")],
    ["#restricted-shares", document.querySelector("#restricted-shares")],
  ]);
  const overview = document.querySelector("#workspace-overview");
  const nav = workspace.querySelector("nav");

  function showView(focus = false) {
    const hash = location.hash;
    const selected = [...nav.querySelectorAll("a")].find(link => !link.hidden && link.hash === hash);
    const screen = screens.get(selected?.hash);
    for (const section of screens.values()) section.hidden = section !== screen;
    document.getElementById("dashboard-title").hidden = Boolean(screen && screen !== activity);
    overview.hidden = Boolean(screen);
    for (const link of nav.querySelectorAll("a")) {
      if (link === (selected ?? nav.querySelector("a"))) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (focus && !workspace.hidden) {
      const target = screen?.querySelector("h2") ?? document.getElementById(selected?.hash.slice(1) || "dashboard-title");
      if (target) {
        target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
        if (screen) window.scrollTo(0, 0);
        else target.scrollIntoView({ block: "start" });
      }
    }
  }

  window.addEventListener("hashchange", () => showView(true));
  showView();

  const types = ["Transfers", "Trades", "Options", "Conversions"];
  const periods = ["Today", "Week", "Month", "Quarter", "Year", "Max"];
  const actions = ["Sample account A moved 12 demonstration shares to Sample account B.", "Sample account C traded 8 demonstration shares.", "Sample account D exercised a fictional option for 5 shares.", "Sample account E converted 3 sample units between classes."];
  const aggregateLabels = ["transfers", "trades", "new investors", "investor inquiries", "DSIP shares sold", "ESOP shares sold", "private placement shares sold", "employee share grants vested", "shares marked unrestricted"];

  function create(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
  }

  function listButtons(parent, labels, selected, handle) {
    labels.forEach((label, index) => {
      const button = create("button", "activity-chip", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(index === selected));
      button.onclick = () => {
        handle(index);
        for (const chip of parent.children) chip.setAttribute("aria-pressed", String(chip === button));
      };
      parent.append(button);
    });
  }

  for (const [classIndex, stockClass] of ["Class A Stock", "Class B Stock"].entries()) {
    const pair = create("div", "activity-pair");
    const card = create("article", "activity-card");
    const heading = create("h3", "", stockClass);
    heading.id = "activity-stock-" + classIndex;
    card.setAttribute("aria-labelledby", heading.id);
    const cardHeader = create("div", "activity-card-header");
    const filters = create("div", "activity-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", stockClass + " activity filters");
    cardHeader.append(heading, filters);
    const log = create("ol", "activity-log");
    log.setAttribute("aria-live", "polite");
    const pager = create("div", "activity-pager");
    const count = create("span");
    const next = create("button", "activity-next");
    next.type = "button";
    next.setAttribute("aria-label", "Next " + stockClass + " page");
    const nextImage = create("img");
    nextImage.src = "/portal-assets/imgVector.svg";
    nextImage.alt = "";
    const nextBackground = create("img", "activity-next-background");
    nextBackground.src = "/portal-assets/imgEllipse1.svg";
    nextBackground.alt = "";
    next.append(nextBackground, nextImage);
    const galleryMarker = create("div", "activity-log-marker");
    const galleryMarkerImage = create("img");
    galleryMarkerImage.src = "/portal-assets/imgGroup223.svg";
    galleryMarkerImage.alt = "";
    galleryMarker.append(galleryMarkerImage);
    const pagesMarker = create("img");
    pagesMarker.src = "/portal-assets/imgGroup222.svg";
    pagesMarker.alt = "";
    let filter = classIndex === 1 ? 0 : -1, page = 0;
    const records = Array.from({ length: 16 }, (_, index) => ({ type: (index + classIndex) % types.length, day: 18 - index }));
    function showLog() {
      const shown = records.filter(row => filter < 0 || row.type === filter);
      const pages = Math.ceil(shown.length / 5);
      log.replaceChildren(...shown.slice(page * 5, page * 5 + 5).map(record => {
        const row = create("li");
        const date = create("time", "", "Apr. " + record.day + ", 2025");
        date.dateTime = "2025-04-" + String(record.day).padStart(2, "0");
        const details = create("details");
        const summary = create("summary", "", actions[record.type]);
        const icon = create("span", "activity-detail-icon");
        icon.setAttribute("aria-hidden", "true");
        for (const name of ["imgBoxArrowBg45.svg", "imgBoxArrow45.svg"]) {
          const part = create("img");
          part.src = "/portal-assets/" + name;
          part.alt = "";
          icon.append(part);
        }
        summary.append(icon);
        details.append(summary, create("p", "", types[record.type] + " · Demonstration only. No transaction was submitted."));
        row.append(date, details);
        return row;
      }));
      count.textContent = "Page " + (page + 1) + " of " + pages;
      next.hidden = pagesMarker.hidden = pages < 2;
    }
    listButtons(filters, types, filter, index => {
      filter = filter === index ? -1 : index;
      page = 0;
      showLog();
      return filter;
    });
    for (const [index, button] of [...filters.children].entries()) {
      const click = button.onclick;
      button.onclick = () => { click(); button.setAttribute("aria-pressed", String(filter === index)); };
    }
    next.onclick = () => { page = (page + 1) % Math.ceil(records.length / 5); showLog(); };
    pager.append(count, pagesMarker, next);
    card.append(cardHeader, log, galleryMarker, pager);
    showLog();

    const insights = create("aside", "activity-insights");
    const insightHeading = create("h3", "", "Insights");
    insightHeading.id = "activity-insights-" + classIndex;
    insights.setAttribute("aria-labelledby", insightHeading.id);
    const ranges = create("div", "activity-ranges");
    ranges.setAttribute("role", "group");
    ranges.setAttribute("aria-label", stockClass + " insights period");
    const metrics = create("ul", "activity-metrics");
    metrics.setAttribute("aria-live", "polite");
    function showInsights(period) {
      metrics.replaceChildren(...aggregateLabels.map((label, index) => {
        const row = create("li");
        row.append(create("strong", "", (period + 1) * (classIndex + index + 2)), " " + label);
        return row;
      }));
      metrics.append(create("li", "", "DWAC shares: " + (period + 2) + " in · " + period + " out"));
    }
    listButtons(ranges, periods, 0, showInsights);
    showInsights(0);
    insights.append(insightHeading, ranges, metrics);
    pair.append(card, insights);
    activity.append(pair);
  }
})();
