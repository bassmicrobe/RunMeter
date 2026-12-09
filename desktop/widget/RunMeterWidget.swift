// macOS widget showing the remaining usage that the RunMeter app writes into the
// shared App Group folder. It makes no network requests.
import Foundation
import SwiftUI
import WidgetKit
import os

private let logger = Logger(subsystem: "jp.cybereye-tech.runmeter.widget", category: "data")

struct UsageLine: Decodable {
    let id: String
    let name: String
    let state: String
    let stale: Bool
    let remainingPercent: Double?
    let remainingCredits: Double?
    let windowLabel: String?
    let resetsAt: String?
    let updatedAt: String?
}

struct UsagePayload: Decodable {
    let version: Int
    let generatedAt: String
    let providers: [UsageLine]
}

private func parseDate(_ value: String?) -> Date? {
    guard let value else { return nil }
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let date = formatter.date(from: value) { return date }
    formatter.formatOptions = [.withInternetDateTime]
    return formatter.date(from: value)
}

private func shortTime(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "ja_JP")
    formatter.setLocalizedDateFormatFromTemplate("MdHm")
    return formatter.string(from: date)
}

private func loadPayload() -> UsagePayload? {
    guard
        let group = Bundle.main.object(forInfoDictionaryKey: "RunMeterAppGroup") as? String,
        let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
        let data = try? Data(contentsOf: folder.appendingPathComponent("widget.json")),
        let payload = try? JSONDecoder().decode(UsagePayload.self, from: data),
        payload.version == 1
    else {
        logger.notice("no readable usage data")
        return nil
    }
    logger.notice("loaded \(payload.providers.count, privacy: .public) usage lines")
    return payload
}

struct UsageEntry: TimelineEntry {
    let date: Date
    let payload: UsagePayload?
}

struct UsageTimeline: TimelineProvider {
    func placeholder(in context: Context) -> UsageEntry {
        UsageEntry(date: Date(), payload: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (UsageEntry) -> Void) {
        completion(UsageEntry(date: Date(), payload: loadPayload()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<UsageEntry>) -> Void) {
        let now = Date()
        let entry = UsageEntry(date: now, payload: loadPayload())
        completion(Timeline(entries: [entry], policy: .after(now.addingTimeInterval(15 * 60))))
    }
}

/// The app may not be running, so a passed reset time is checked here as well.
private func valueText(_ line: UsageLine, now: Date) -> String {
    if line.state == "waiting" { return "更新待ち" }
    if let reset = parseDate(line.resetsAt), reset <= now { return "更新待ち" }
    if let percent = line.remainingPercent { return "残り\(Int(percent.rounded(.down)))%" }
    if let credits = line.remainingCredits {
        return "残り\(Int(credits.rounded(.down)).formatted(.number.locale(Locale(identifier: "ja_JP"))))"
    }
    return "取得できません"
}

private func detailText(_ line: UsageLine) -> String {
    var parts: [String] = []
    if let label = line.windowLabel { parts.append(label) }
    if let reset = parseDate(line.resetsAt) { parts.append("リセット \(shortTime(reset))") }
    if let updated = parseDate(line.updatedAt) {
        parts.append("\(line.stale ? "前回" : "")取得 \(shortTime(updated))")
    }
    return parts.joined(separator: "・")
}

struct UsageView: View {
    @Environment(\.widgetFamily) private var family
    let entry: UsageEntry

    var body: some View {
        VStack(alignment: .leading, spacing: family == .systemSmall ? 6 : 3) {
            Text("RunMeter").font(.caption2.bold()).foregroundStyle(.secondary)
            if let payload = entry.payload {
                if payload.providers.isEmpty {
                    Text("接続中のサービスはありません").font(.caption)
                } else if family == .systemSmall {
                    small(payload.providers)
                } else {
                    medium(payload.providers)
                }
            } else {
                Text("RunMeterを起動してください").font(.caption)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func small(_ lines: [UsageLine]) -> some View {
        let shown = Array(lines.prefix(3))
        ForEach(shown, id: \.id) { line in
            VStack(alignment: .leading, spacing: 0) {
                Text(line.name).font(.caption2).foregroundStyle(.secondary)
                Text(valueText(line, now: entry.date)).font(.callout.bold().monospacedDigit())
            }
        }
        if let oldest = shown.compactMap({ parseDate($0.updatedAt) }).min() {
            Text("取得 \(shortTime(oldest))").font(.system(size: 9)).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func medium(_ lines: [UsageLine]) -> some View {
        ForEach(lines.prefix(4), id: \.id) { line in
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(line.name).font(.caption)
                    Spacer()
                    Text(valueText(line, now: entry.date)).font(.caption.bold().monospacedDigit())
                }
                Text(detailText(line))
                    .font(.system(size: 9))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
    }
}

struct RunMeterWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "RunMeterUsage", provider: UsageTimeline()) { entry in
            UsageView(entry: entry).containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("RunMeter")
        .description("AIサービスの残量を表示します。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct RunMeterWidgetBundle: WidgetBundle {
    var body: some Widget {
        RunMeterWidget()
    }
}
