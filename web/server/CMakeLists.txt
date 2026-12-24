find_package(Boost REQUIRED COMPONENTS iostreams json)
find_package(Threads REQUIRED)

add_executable(taxivis_server main.cpp)
target_compile_features(taxivis_server PRIVATE cxx_std_17)
target_include_directories(taxivis_server PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
target_link_libraries(taxivis_server PRIVATE Boost::iostreams Boost::json Threads::Threads)

if(BUILD_TESTING)
    set(SAMPLE ${CMAKE_CURRENT_SOURCE_DIR}/../../data/sample_merged_1.kdtrip)
    find_package(Python3 REQUIRED COMPONENTS Interpreter)
    add_test(NAME web_server_regression
        COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../tests/server_regression.py
            $<TARGET_FILE:taxivis_server> ${SAMPLE})
    # The desktop application is the reference for query results.
    add_executable(web_query_parity ../tests/query_parity.cpp)
    target_include_directories(web_query_parity PRIVATE ../../src/TaxiVis ${Boost_INCLUDE_DIRS})
    target_link_libraries(web_query_parity PRIVATE taxivis_widgets)
    add_test(NAME web_query_parity COMMAND web_query_parity)
    set_tests_properties(web_server_regression web_query_parity PROPERTIES TIMEOUT 60 ENVIRONMENT
        "QT_QPA_PLATFORM=offscreen;TAXIVIS_DATA=${SAMPLE};TZ=America/Lima")
endif()
