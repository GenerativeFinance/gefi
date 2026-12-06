import CoreGraphics
import CoreText
import Foundation
import ImageIO
import Vision

struct Field: Decodable {
    let label: String
    let field: String
    let value: String?
}

struct Page: Decodable {
    let width: Int
    let height: Int
    let labelLineBaselineFromTop: Int
    let lineSpacing: Int
    let heading: String
    let footer: String
    let condition: String
    let fields: [Field]
}

enum HarnessError: Error {
    case invalidPage, cannotWriteImage, invalidInvocation, unsupportedRevision
}

func normalized(_ rect: CGRect, width: CGFloat, height: CGFloat) -> [Double] {
    [
        Double(rect.minX / width), Double(1 - rect.maxY / height),
        Double(rect.maxX / width), Double(1 - rect.minY / height),
    ]
}

func render(_ page: Page, to url: URL) throws -> [String: [Double]] {
    guard page.width == 1200, page.height == 900, page.fields.count == 3,
          let bitmap = CGContext(
            data: nil, width: page.width, height: page.height, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          ) else {
        throw HarnessError.invalidPage
    }
    let width = CGFloat(page.width)
    let height = CGFloat(page.height)
    bitmap.setFillColor(CGColor(gray: 1, alpha: 1))
    bitmap.fill(CGRect(x: 0, y: 0, width: width, height: height))
    bitmap.textMatrix = .identity
    bitmap.setStrokeColor(CGColor(gray: 0.72, alpha: 1))
    bitmap.setLineWidth(2)
    bitmap.stroke(CGRect(x: 35, y: 42, width: 1130, height: 816))

    func draw(_ text: String, pointSize: CGFloat, gray: CGFloat, x: CGFloat, fromTop: CGFloat) -> CTLine {
        let font = CTFontCreateWithName("Arial" as CFString, pointSize, nil)
        let attrs: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: gray, alpha: 1),
        ]
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attrs))
        bitmap.textPosition = CGPoint(x: x, y: height - fromTop)
        CTLineDraw(line, bitmap)
        return line
    }

    _ = draw(page.heading, pointSize: 50, gray: 0.06, x: 65, fromTop: 120)
    _ = draw("PUBLIC SYNTHETIC TRADE RESEARCH", pointSize: 23, gray: 0.28, x: 65, fromTop: 170)
    _ = draw(page.footer, pointSize: 22, gray: 0.25, x: 65, fromTop: 796)
    _ = draw("PAGE 1 OF 1", pointSize: 20, gray: 0.25, x: 940, fromTop: 830)
    var labels: [String: [Double]] = [:]
    for (index, field) in page.fields.enumerated() {
        let lineTop = CGFloat(page.labelLineBaselineFromTop + index * page.lineSpacing)
        let faint = page.condition == "low_contrast"
        let prefix = "\(field.label): "
        let text = prefix + (field.value ?? "")
        let line = draw(text, pointSize: faint ? 24 : 37, gray: faint ? 0.72 : 0.07, x: 65, fromTop: lineTop)
        guard field.value != nil else { continue }
        var ascent: CGFloat = 0
        var descent: CGFloat = 0
        let lineLength = CTLineGetTypographicBounds(line, &ascent, &descent, nil)
        let start = CTLineGetOffsetForStringIndex(line, prefix.utf16.count, nil)
        labels[field.field] = normalized(
            CGRect(x: 65 + start, y: height - lineTop - descent,
                   width: lineLength - start, height: ascent + descent),
            width: width, height: height
        )
    }
    guard let image = bitmap.makeImage(),
          let destination = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil) else {
        throw HarnessError.cannotWriteImage
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else {
        throw HarnessError.cannotWriteImage
    }
    return labels
}

func read(_ url: URL) throws -> [[String: Any]] {
    guard VNRecognizeTextRequest.supportedRevisions.contains(3) else {
        throw HarnessError.unsupportedRevision
    }
    let request = VNRecognizeTextRequest()
    request.revision = 3
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(url: url, options: [:]).perform([request])
    return (request.results ?? []).compactMap { observation in
        guard let choice = observation.topCandidates(1).first else { return nil }
        var evidence: [String: Any] = [
            "line": choice.string,
            "confidence": Double(choice.confidence),
            "valueBox": NSNull(),
        ]
        let line = choice.string
        if let delimiter = line.firstIndex(of: ":"),
           let start = line[line.index(after: delimiter)...].firstIndex(where: { !$0.isWhitespace }),
           let end = line.lastIndex(where: { !$0.isWhitespace }),
           let region = try? choice.boundingBox(for: start..<line.index(after: end)) {
            evidence["valueBox"] = normalized(region.boundingBox, width: 1, height: 1)
        }
        return evidence
    }
}

let args = CommandLine.arguments
guard args.count == 3 else { throw HarnessError.invalidInvocation }
let url = URL(fileURLWithPath: args[2])
let result: Any
switch args[1] {
case "render":
    let page = try JSONDecoder().decode(Page.self, from: FileHandle.standardInput.readDataToEndOfFile())
    result = try render(page, to: url)
case "read":
    result = try read(url)
default:
    throw HarnessError.invalidInvocation
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys]))
