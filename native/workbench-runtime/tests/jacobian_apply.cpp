// Applies one MIJLENS1 layer to a residual: result = J . r.
//
// This is the worker-side analysis readout. It keeps exactly one matrix
// resident, uses the reader's validation, and emits the resulting row so an
// independent Float64 implementation can be compared against it.
#include "jacobian_lens.h"

#include <nlohmann/json.hpp>

#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

int main(int argc, char ** argv) {
    std::string asset_path, residual_path;
    int layer = -1;
    for (int index = 1; index < argc; ++index) {
        const std::string flag = argv[index];
        if (index + 1 >= argc) {
            std::cerr << "usage: --asset <path> --layer <n> --residual <json>\n";
            return 2;
        }
        if (flag == "--asset") asset_path = argv[++index];
        else if (flag == "--layer") layer = std::stoi(argv[++index]);
        else if (flag == "--residual") residual_path = argv[++index];
        else {
            std::cerr << "unknown flag " << flag << '\n';
            return 2;
        }
    }
    if (asset_path.empty() || residual_path.empty() || layer < 0) {
        std::cerr << "usage: --asset <path> --layer <n> --residual <json>\n";
        return 2;
    }

    try {
        const auto asset = jacobian::JacobianAsset::open(asset_path);
        if (!asset.has_layer(layer)) throw std::runtime_error("JACOBIAN_LAYER_MISSING");

        std::ifstream input(residual_path, std::ios::binary);
        if (!input) throw std::runtime_error("RESIDUAL_MISSING");
        const auto parsed = nlohmann::json::parse(input);
        const auto & residual = parsed.at("residual");
        if (!residual.is_array() || residual.size() != asset.dimension())
            throw std::runtime_error("RESIDUAL_DIMENSION");

        // Exactly one matrix is resident here: this is the approved bound.
        const auto matrix = asset.read_layer(layer);
        const uint32_t dimension = asset.dimension();
        std::vector<double> result(dimension, 0.0);
        for (uint32_t row = 0; row < dimension; ++row) {
            double sum = 0.0;
            const size_t base = static_cast<size_t>(row) * dimension;
            for (uint32_t column = 0; column < dimension; ++column)
                sum += static_cast<double>(matrix[base + column]) * residual[column].get<double>();
            result[row] = sum;
        }

        nlohmann::json out;
        out["layer"] = layer;
        out["dimension"] = dimension;
        out["result"] = result;
        std::cout << out.dump() << std::endl;
        return 0;
    } catch (const std::exception & error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
