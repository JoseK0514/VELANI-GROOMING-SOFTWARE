// swift-tools-version: 6.0
// The network code of the iPhone app as a package that Swift on Linux builds.
// `run.sh` writes the versions of project.yml in here, so they cannot differ.
import PackageDescription

let package = Package(
    name: "LiveServer",
    dependencies: [
        .package(url: "https://github.com/apple/swift-openapi-generator", exact: "@swift-openapi-generator@"),
        .package(url: "https://github.com/apple/swift-openapi-runtime", exact: "@swift-openapi-runtime@"),
        .package(url: "https://github.com/apple/swift-openapi-urlsession", exact: "@swift-openapi-urlsession@"),
        .package(url: "https://github.com/apple/swift-http-types", exact: "@swift-http-types@"),
    ],
    targets: [
        .target(
            name: "VelaniGroom",
            dependencies: [
                .product(name: "OpenAPIRuntime", package: "swift-openapi-runtime"),
                .product(name: "OpenAPIURLSession", package: "swift-openapi-urlsession"),
                .product(name: "HTTPTypes", package: "swift-http-types"),
            ],
            plugins: [.plugin(name: "OpenAPIGenerator", package: "swift-openapi-generator")]
        ),
        .testTarget(name: "LiveServerTests", dependencies: ["VelaniGroom"]),
    ]
)
