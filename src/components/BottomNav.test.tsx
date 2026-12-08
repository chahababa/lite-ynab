// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BottomNav } from "@/components/BottomNav";

const testState = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => testState.pathname,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href, ...props }, children),
}));

describe("BottomNav", () => {
  beforeEach(() => {
    testState.pathname = "/";
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the tabs with quick-entry as the primary center action", () => {
    render(createElement(BottomNav));

    expect(screen.getByRole("navigation", { name: "主要導覽" })).toBeInTheDocument();
    expect(screen.getByText("本月")).toBeInTheDocument();
    expect(screen.getByLabelText("記一筆").getAttribute("href")).toBe("/quick-entry");
    expect(screen.getByText("交易")).toBeInTheDocument();
  });

  it("marks the current page tab with aria-current", () => {
    testState.pathname = "/transactions";

    render(createElement(BottomNav));

    const active = screen.getByText("交易").closest("a");
    expect(active).toHaveAttribute("aria-current", "page");
  });

  it("stays hidden on login but shows on quick-entry (the landing page)", () => {
    testState.pathname = "/login";
    const { container } = render(createElement(BottomNav));
    expect(container.firstElementChild).toBeNull();
    cleanup();

    testState.pathname = "/quick-entry";
    render(createElement(BottomNav));
    expect(screen.getByRole("navigation", { name: "主要導覽" })).toBeInTheDocument();
  });

  it("links the month tab to /month", () => {
    render(createElement(BottomNav));
    expect(screen.getByText("本月").closest("a")?.getAttribute("href")).toBe("/month");
  });

  it("offers budget and settings tabs instead of a card-inbox tab", () => {
    render(createElement(BottomNav));

    expect(screen.getByText("預算").closest("a")?.getAttribute("href")).toBe("/budget-allocation");
    expect(screen.getByText("設定").closest("a")?.getAttribute("href")).toBe("/settings");
    expect(screen.queryByText("刷卡")).not.toBeInTheDocument();
    const labels = Array.from(screen.getByRole("navigation").querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(labels).toEqual(["/month", "/budget-allocation", "/quick-entry", "/transactions", "/settings"]);
  });

  it("keeps a tab highlighted on its sub-pages", () => {
    testState.pathname = "/settings/recurring-expenses";
    render(createElement(BottomNav));

    expect(screen.getByText("設定").closest("a")).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("預算").closest("a")).not.toHaveAttribute("aria-current");
  });
});
